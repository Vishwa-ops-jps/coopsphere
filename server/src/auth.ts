import './env.js';
import { NextFunction, Request, Response, Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { rateLimit } from 'express-rate-limit';
import { audit, pool, wrap } from './db.js';
import { HttpError } from './errors.js';

export type AuthUser = {
  id: string;
  role: string;
  branch_id: string;
  name: string;
  branch_name?: string;
  member_id?: string | null;
};

function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET || '';
  if (secret.length < 32) {
    throw new HttpError('Server configuration error', 500);
  }
  return secret;
}

export const loginRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.LOGIN_RATE_LIMIT || 25),
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many sign-in attempts. Please wait a few minutes and try again.',
  },
});

export const auth =
  (...roles: string[]) =>
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const header = req.headers.authorization || '';
      const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
      if (!token) return res.status(401).json({ error: 'Please sign in' });
      const secret = getJwtSecret();
      const u = jwt.verify(token, secret) as AuthUser;
      if (roles.length && !roles.includes(u.role)) {
        return res.status(403).json({ error: 'Not permitted for your role' });
      }
      (req as any).u = u;
      next();
    } catch (err) {
      if (err instanceof HttpError) {
        return res.status(err.status).json({ error: err.message });
      }
      if (err instanceof jwt.TokenExpiredError) {
        return res.status(401).json({ error: 'Session expired. Please sign in again.' });
      }
      res.status(401).json({ error: 'Please sign in' });
    }
  };

export const me = (req: Request) => (req as any).u as AuthUser;

export const authRouter = Router();

authRouter.get('/me', auth(), (req, res) => {
  res.json({ user: me(req) });
});

authRouter.post('/logout', auth(), async (req, res) => {
  const u = me(req);
  try {
    await audit(pool, u.id, 'logout', 'user', u.id);
  } catch {
    // Allow client session sign-out even if audit logging fails temporarily.
  }
  res.json({ ok: true });
});

authRouter.post(
  '/login',
  loginRateLimit,
  wrap(async (req, res) => {
    const { username, password } = req.body || {};
    if (
      typeof username !== 'string' ||
      typeof password !== 'string' ||
      !username.trim() ||
      !password ||
      username.length > 128 ||
      password.length > 1024
    ) {
      return res.status(400).json({ error: 'Username and password are required' });
    }
    const cleanUsername = username.trim();
    const secret = getJwtSecret();

    const r = await pool.query(
      'SELECT u.*, b.name AS branch_name FROM users u LEFT JOIN branches b ON b.id=u.branch_id WHERE u.username=$1',
      [cleanUsername]
    );
    const u = r.rows[0];
    const hasValidHash =
      typeof u?.password_hash === 'string' && u.password_hash.startsWith('$2');
    const passwordMatches = hasValidHash
      ? await bcrypt.compare(password, u.password_hash)
      : false;
    const isActive = !u?.status || u.status === 'active';

    if (!u || !passwordMatches || !isActive) {
      await audit(pool, null, 'login_failed', 'user', cleanUsername, {
        reason: !u ? 'unknown_user' : !isActive ? 'inactive_account' : 'invalid_password',
      });
      return res.status(401).json({ error: 'Invalid username or password' });
    }

    await audit(pool, u.id, 'login', 'user', u.id);
    const p: AuthUser = {
      id: u.id,
      role: u.role,
      branch_id: u.branch_id,
      name: u.name,
      branch_name: u.branch_name,
      member_id: u.member_id || null,
    };
    res.json({ token: jwt.sign(p, secret, { expiresIn: '2h' }), user: p });
  })
);

function normalizePhone(phone: unknown): string {
  const digits = String(phone || '').replace(/\D/g, '');
  return digits.length > 10 ? digits.slice(-10) : digits;
}

authRouter.post(
  '/customer-register',
  loginRateLimit,
  wrap(async (req, res) => {
    const { name, account_number, phone, email, username, password } = req.body || {};
    const acctNo = typeof account_number === 'string' ? account_number.trim() : '';
    const normPhone = normalizePhone(phone);
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const cleanUser =
      typeof username === 'string' && username.trim() ? username.trim() : cleanEmail;

    if (!normPhone || !cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw new HttpError('Phone number and valid email are required');
    }
    if (typeof password !== 'string' || password.length < 6 || password.length > 128) {
      throw new HttpError('Password must be 6–128 characters');
    }

    const userTaken = await pool.query(
      'SELECT id FROM users WHERE LOWER(username)=LOWER($1)',
      [cleanUser]
    );
    if (userTaken.rows.length) {
      throw new HttpError('Username is already taken. Please choose another username.', 409);
    }

    let member: any = null;
    if (acctNo) {
      const r = await pool.query(
        `SELECT m.*, a.account_number, b.name AS branch_name
         FROM accounts a
         JOIN members m ON m.id = a.member_id
         LEFT JOIN branches b ON b.id = m.branch_id
         WHERE UPPER(a.account_number) = UPPER($1) AND a.status <> 'closed'`,
        [acctNo]
      );
      member = r.rows[0] || null;
      if (member) {
        const existingLogin = await pool.query(
          'SELECT id FROM users WHERE member_id=$1',
          [member.id]
        );
        if (existingLogin.rows.length) {
          throw new HttpError('Customer login already exists for this account. Please sign in.', 409);
        }
        if (!member.email) {
          await pool.query('UPDATE members SET email=$1 WHERE id=$2', [cleanEmail, member.id]);
        }
      }
    }

    if (!member) {
      const displayName =
        typeof name === 'string' && name.trim() ? name.trim() : cleanUser;
      const branch = (
        await pool.query("SELECT id, name FROM branches ORDER BY (code = 'HO') DESC LIMIT 1")
      ).rows[0];
      if (!branch) throw new HttpError('No bank branch configured', 500);

      const newMember = (
        await pool.query(
          `INSERT INTO members(name, phone, email, branch_id)
           VALUES($1, $2, $3, $4) RETURNING *`,
          [displayName, normPhone, cleanEmail, branch.id]
        )
      ).rows[0];
      const newAcct = (
        await pool.query(
          `INSERT INTO accounts(member_id, type, balance, branch_id)
           VALUES($1, 'savings', 0, $2) RETURNING account_number`,
          [newMember.id, branch.id]
        )
      ).rows[0];
      member = {
        ...newMember,
        account_number: newAcct.account_number,
        branch_name: branch.name,
      };
    }

    const hash = await bcrypt.hash(password, 12);
    const created = (
      await pool.query(
        `INSERT INTO users(username, password_hash, name, role, branch_id, member_id)
         VALUES($1, $2, $3, 'member', $4, $5)
         RETURNING id, role, branch_id, name, member_id`,
        [cleanUser, hash, member.name, member.branch_id, member.id]
      )
    ).rows[0];

    await audit(pool, created.id, 'customer_register', 'member', member.id, {
      account_number: member.account_number,
      username: cleanUser,
    });

    const secret = getJwtSecret();
    const p: AuthUser = {
      id: created.id,
      role: created.role,
      branch_id: created.branch_id,
      name: created.name,
      branch_name: member.branch_name,
      member_id: created.member_id,
    };
    res.status(201).json({ token: jwt.sign(p, secret, { expiresIn: '2h' }), user: p });
  })
);
