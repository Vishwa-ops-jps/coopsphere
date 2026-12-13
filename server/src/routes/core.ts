import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { auth, me } from '../auth.js';
import { audit, pool, wrap } from '../db.js';
import { HttpError } from '../errors.js';

export const coreRouter = Router();

coreRouter.get(
  '/dashboard/summary',
  auth(),
  wrap(async (req, res) => {
    const branchId = req.query.branch_id as string | undefined;
    const bf = branchId ? ' WHERE branch_id=$1' : '';
    const params = branchId ? [branchId] : [];
    const r = await pool.query(
      `SELECT
        (SELECT count(*) FROM members${bf}) members,
        (SELECT count(*) FROM accounts${bf}) accounts,
        (SELECT COALESCE(sum(balance),0) FROM accounts${bf}) deposits,
        (SELECT COALESCE(sum(principal),0) FROM loans WHERE status='sanctioned'${branchId ? ' AND member_id IN (SELECT id FROM members WHERE branch_id=$1)' : ''}) loans,
        (SELECT count(*) FROM transactions WHERE status='pending')+(SELECT count(*) FROM loans WHERE status='pending') pending,
        (SELECT COALESCE(sum(amount),0) FROM transactions WHERE status='posted' AND created_at::date=current_date) today,
        (SELECT count(*) FROM loans WHERE npa_status='npa') npa_count`,
      params
    );
    const wk = await pool.query(
      `SELECT to_char(d,'Dy') AS "day", COALESCE(sum(t.amount),0) total
       FROM generate_series(current_date-6,current_date,'1 day'::interval) d
       LEFT JOIN transactions t ON t.created_at::date=d::date AND t.status='posted'
       GROUP BY d ORDER BY d`
    );
    const byType = await pool.query(
      `SELECT type, count(*) count, COALESCE(sum(balance),0) total FROM accounts GROUP BY type ORDER BY count DESC`
    );
    const recent = await pool.query(
      `SELECT t.id, t.type, t.amount, t.status, t.created_at, a.account_number, m.name member_name
       FROM transactions t JOIN accounts a ON a.id=t.account_id JOIN members m ON m.id=a.member_id
       ORDER BY t.created_at DESC LIMIT 5`
    );
    res.json({
      ...r.rows[0],
      week: wk.rows,
      accountTypes: byType.rows,
      recentTransactions: recent.rows,
    });
  })
);

// Members & KYC
coreRouter.get(
  '/members',
  auth(),
  wrap(async (req, res) => {
    const u = me(req);
    const t = `%${req.query.q || ''}%`;
    const canViewAll = ['admin', 'auditor'].includes(u.role);
    const branchFilter = canViewAll
      ? ''
      : ' AND m.branch_id=$2';
    const r = await pool.query(
      `SELECT m.*, b.name branch_name FROM members m
       LEFT JOIN branches b ON b.id=m.branch_id
       WHERE (m.name ILIKE $1 OR m.member_number ILIKE $1 OR m.phone ILIKE $1)${branchFilter}
       ORDER BY m.created_at DESC LIMIT 100`,
      canViewAll ? [t] : [t, u.branch_id]
    );
    res.json(r.rows);
  })
);

coreRouter.post(
  '/members',
  auth('officer', 'manager', 'admin'),
  wrap(async (req, res) => {
    const u = me(req);
    const b = req.body;
    if (!b.name?.trim()) throw new HttpError('Name is required');
    if (b.phone) {
      const branchFilter = u.role === 'admin' ? '' : ' AND branch_id=$2';
      const d = await pool.query(
        `SELECT member_number FROM members WHERE phone=$1${branchFilter}`,
        u.role === 'admin' ? [b.phone] : [b.phone, u.branch_id]
      );
      if (d.rows.length && !b.confirmDuplicate) {
        return res.status(409).json({
          error: `Possible duplicate of ${d.rows[0].member_number}. Confirm to continue.`,
        });
      }
    }
    const pan = b.pan ? String(b.pan).replace(/.(?=.{4})/g, 'X') : null;
    const aadhaar = b.aadhaar
      ? String(b.aadhaar).replace(/.(?=.{4})/g, 'X')
      : null;
    const sanitizeImg = (v: unknown) => {
      if (!v || typeof v !== 'string') return null;
      if (!/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(v) || v.length > 350000) {
        throw new HttpError('Invalid or oversized KYC image (max ~250 KB)');
      }
      return v;
    };
    const kycPhotoUrl = sanitizeImg(b.kyc_photo_url);
    const kycDocUrl = sanitizeImg(b.kyc_doc_url);
    const r = await pool.query(
      `INSERT INTO members(name,phone,email,pan_masked,aadhaar_masked,dob,address,nominee_name,nominee_relation,kyc_doc_type,kyc_photo_url,kyc_doc_url,branch_id,created_by)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
      [
        b.name,
        b.phone || null,
        b.email || null,
        pan,
        aadhaar,
        b.dob || null,
        b.address || null,
        b.nominee_name || null,
        b.nominee_relation || null,
        b.kyc_doc_type || 'PAN+Aadhaar',
        kycPhotoUrl,
        kycDocUrl,
        u.role === 'admin' ? b.branch_id || u.branch_id : u.branch_id,
        u.id,
      ]
    );
    await audit(pool, u.id, 'create', 'member', r.rows[0].id, { name: b.name });
    res.status(201).json(r.rows[0]);
  })
);

coreRouter.post(
  '/members/:id/kyc',
  auth('officer', 'manager', 'admin'),
  wrap(async (req, res) => {
    const u = me(req);
    const status = req.body.status === 'verified' ? 'verified' : 'rejected';
    const branchFilter = u.role === 'admin' ? '' : ' AND branch_id=$4';
    const r = await pool.query(
      `UPDATE members SET kyc_status=$1, kyc_verified_by=$2 WHERE id=$3
       ${branchFilter} RETURNING *`,
      u.role === 'admin'
        ? [status, u.id, req.params.id]
        : [status, u.id, req.params.id, u.branch_id]
    );
    if (!r.rows.length) throw new HttpError('Member not found', 404);
    await audit(pool, u.id, `kyc_${status}`, 'member', req.params.id);
    res.json(r.rows[0]);
  })
);

coreRouter.post(
  '/members/:id/documents',
  auth('officer', 'manager', 'admin'),
  wrap(async (req, res) => {
    const u = me(req);
    const { kyc_photo_url, kyc_doc_url } = req.body || {};
    const valid = (v: unknown) =>
      v === undefined ||
      v === null ||
      (typeof v === 'string' &&
        /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(v) &&
        v.length <= 350000);
    if (!valid(kyc_photo_url) || !valid(kyc_doc_url)) {
      throw new HttpError('Invalid or oversized KYC image (max ~250 KB)');
    }
    const branchFilter = u.role === 'admin' ? '' : ' AND branch_id=$4';
    const r = await pool.query(
      `UPDATE members
       SET kyc_photo_url = COALESCE($1, kyc_photo_url),
           kyc_doc_url = COALESCE($2, kyc_doc_url)
       WHERE id=$3${branchFilter} RETURNING *`,
      u.role === 'admin'
        ? [kyc_photo_url ?? null, kyc_doc_url ?? null, req.params.id]
        : [kyc_photo_url ?? null, kyc_doc_url ?? null, req.params.id, u.branch_id]
    );
    if (!r.rows.length) throw new HttpError('Member not found', 404);
    await audit(pool, u.id, 'upload_kyc_docs', 'member', req.params.id);
    res.json(r.rows[0]);
  })
);

coreRouter.post(
  '/members/:id/create-login',
  auth('officer', 'manager', 'admin'),
  wrap(async (req, res) => {
    const u = me(req);
    const { username, password } = req.body || {};
    if (typeof password !== 'string' || password.length < 6 || password.length > 128) {
      throw new HttpError('Password must be 6–128 characters');
    }
    const branchFilter = u.role === 'admin' ? '' : ' AND branch_id=$2';
    const mRes = await pool.query(
      `SELECT * FROM members WHERE id=$1${branchFilter}`,
      u.role === 'admin' ? [req.params.id] : [req.params.id, u.branch_id]
    );
    const member = mRes.rows[0];
    if (!member) throw new HttpError('Member not found', 404);

    const cleanUser =
      typeof username === 'string' && username.trim()
        ? username.trim()
        : member.member_number;
    const hash = await bcrypt.hash(password, 12);
    const existing = await pool.query(
      'SELECT id FROM users WHERE member_id=$1',
      [member.id]
    );
    let userRow;
    if (existing.rows.length) {
      userRow = (
        await pool.query(
          `UPDATE users SET username=$1, password_hash=$2, name=$3, status='active'
           WHERE member_id=$4 RETURNING id, username, name, role, member_id`,
          [cleanUser, hash, member.name, member.id]
        )
      ).rows[0];
    } else {
      userRow = (
        await pool.query(
          `INSERT INTO users(username, password_hash, name, role, branch_id, member_id)
           VALUES($1, $2, $3, 'member', $4, $5)
           RETURNING id, username, name, role, member_id`,
          [cleanUser, hash, member.name, member.branch_id, member.id]
        )
      ).rows[0];
    }
    await audit(pool, u.id, 'create_member_login', 'member', member.id, {
      username: cleanUser,
    });
    res.status(201).json(userRow);
  })
);

coreRouter.get(
  '/portal/me',
  auth('member'),
  wrap(async (req, res) => {
    const u = me(req);
    if (!u.member_id) throw new HttpError('No member profile linked to this account', 404);
    const profile = (
      await pool.query(
        `SELECT m.*, b.name AS branch_name
         FROM members m LEFT JOIN branches b ON b.id = m.branch_id
         WHERE m.id=$1`,
        [u.member_id]
      )
    ).rows[0];
    if (!profile) throw new HttpError('Member profile not found', 404);
    const accounts = (
      await pool.query(
        'SELECT * FROM accounts WHERE member_id=$1 ORDER BY created_at DESC',
        [u.member_id]
      )
    ).rows;
    const transactions = (
      await pool.query(
        `SELECT t.*, a.account_number
         FROM transactions t
         JOIN accounts a ON a.id = t.account_id
         WHERE a.member_id=$1
         ORDER BY t.created_at DESC LIMIT 50`,
        [u.member_id]
      )
    ).rows;
    const loans = (
      await pool.query(
        'SELECT * FROM loans WHERE member_id=$1 ORDER BY created_at DESC',
        [u.member_id]
      )
    ).rows;
    const payments = (
      await pool.query(
        'SELECT * FROM payments WHERE member_id=$1 ORDER BY created_at DESC LIMIT 30',
        [u.member_id]
      )
    ).rows;
    res.json({ profile, accounts, transactions, loans, payments });
  })
);

coreRouter.post(
  '/portal/pay-upi',
  auth('member'),
  wrap(async (req, res) => {
    const u = me(req);
    if (!u.member_id) throw new HttpError('Member profile not linked', 404);
    const { purpose, loan_id, account_id, reference_no } = req.body || {};
    const rawAmount = Number(req.body?.amount);
    const amount = Number.isFinite(rawAmount) ? Math.round(rawAmount * 100) : NaN;
    if (!['emi', 'deposit', 'fee'].includes(purpose) || !Number.isSafeInteger(amount) || !(amount > 0)) {
      throw new HttpError('Enter a valid purpose and amount');
    }
    const ref =
      typeof reference_no === 'string' && reference_no.trim()
        ? reference_no.trim()
        : 'UPI-' + Math.random().toString(36).slice(2, 10).toUpperCase();
    const r = await pool.query(
      `INSERT INTO payments(reference_no, member_id, loan_id, account_id, purpose, channel, amount, status, collected_by)
       VALUES($1, $2, $3, $4, $5, 'UPI', $6, 'pending', $7) RETURNING *`,
      [ref, u.member_id, loan_id || null, account_id || null, purpose, amount, u.id]
    );
    await audit(pool, u.id, 'portal_pay_upi', 'payment', r.rows[0].id, { amount, purpose });
    res.status(201).json(r.rows[0]);
  })
);

coreRouter.post(
  '/portal/loans',
  auth('member'),
  wrap(async (req, res) => {
    const u = me(req);
    if (!u.member_id) throw new HttpError('Member profile not linked', 404);
    const { product } = req.body || {};
    const validProducts = ['personal', 'gold', 'business', 'agricultural', 'vehicle', 'mortgage'];
    const rawPrincipal = Number(req.body?.principal);
    const principal = Number.isFinite(rawPrincipal) ? Math.round(rawPrincipal * 100) : NaN;
    const rate = Number(req.body?.rate ?? 10.5);
    const months = Number(req.body?.months);
    if (
      !validProducts.includes(product) ||
      !Number.isSafeInteger(principal) ||
      !(principal > 0) ||
      !Number.isFinite(rate) ||
      !(rate > 0) ||
      !Number.isInteger(months) ||
      !(months > 0 && months <= 360)
    ) {
      throw new HttpError('Enter valid loan product, principal, rate, and tenure');
    }
    const rMonthly = rate / 1200;
    const emi = Math.round(
      (principal * rMonthly * (1 + rMonthly) ** months) / ((1 + rMonthly) ** months - 1)
    );
    const r = await pool.query(
      `INSERT INTO loans(member_id, product, principal, rate, months, emi, maker_id)
       VALUES($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [u.member_id, product, principal, rate, months, emi, u.id]
    );
    await audit(pool, u.id, 'portal_loan_apply', 'loan', r.rows[0].id, { product, principal });
    res.status(201).json(r.rows[0]);
  })
);

coreRouter.post(
  '/portal/transfer',
  auth('member'),
  wrap(async (req, res) => {
    const u = me(req);
    if (!u.member_id) throw new HttpError('Member profile not linked', 404);
    const { from_account_id, to_account_number, note } = req.body || {};
    const rawAmount = Number(req.body?.amount);
    const amount = Number.isFinite(rawAmount) ? Math.round(rawAmount * 100) : NaN;
    const targetNo = typeof to_account_number === 'string' ? to_account_number.trim() : '';
    if (!from_account_id || !targetNo || !Number.isSafeInteger(amount) || !(amount > 0) || amount > 50000000) {
      throw new HttpError('Enter a valid source account, recipient account number, and amount');
    }

    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      const fromRow = (
        await c.query(
          'SELECT * FROM accounts WHERE id=$1 AND member_id=$2 FOR UPDATE',
          [from_account_id, u.member_id]
        )
      ).rows[0];
      if (!fromRow) throw new HttpError('Source account not found', 404);
      if (fromRow.status !== 'active') throw new HttpError('Source account is not active');
      if (fromRow.balance < amount) throw new HttpError('Insufficient account balance');

      const toRow = (
        await c.query(
          'SELECT * FROM accounts WHERE UPPER(account_number)=UPPER($1) FOR UPDATE',
          [targetNo]
        )
      ).rows[0];
      if (!toRow) throw new HttpError('Recipient account number not found', 404);
      if (toRow.status !== 'active') throw new HttpError('Recipient account is not active');
      if (toRow.id === fromRow.id) throw new HttpError('Cannot transfer to the same account');

      await c.query('UPDATE accounts SET balance=balance-$1 WHERE id=$2', [amount, fromRow.id]);
      await c.query('UPDATE accounts SET balance=balance+$1 WHERE id=$2', [amount, toRow.id]);

      const descOut = `Transfer to ${toRow.account_number}${note?.trim() ? ': ' + note.trim() : ''}`;
      const descIn = `Transfer from ${fromRow.account_number}${note?.trim() ? ': ' + note.trim() : ''}`;
      const txOut = (
        await c.query(
          `INSERT INTO transactions(account_id, type, amount, description, maker_id, checker_id, status)
           VALUES($1, 'withdrawal', $2, $3, $4, $4, 'posted') RETURNING *`,
          [fromRow.id, amount, descOut, u.id]
        )
      ).rows[0];
      await c.query(
        `INSERT INTO transactions(account_id, type, amount, description, maker_id, checker_id, status)
         VALUES($1, 'deposit', $2, $3, $4, $4, 'posted')`,
        [toRow.id, amount, descIn, u.id]
      );
      await c.query(
        `INSERT INTO vouchers(txn_id, gl_account, debit, credit)
         VALUES($1, 'Deposits', $2, 0), ($1, 'Deposits', 0, $2)`,
        [txOut.id, amount]
      );
      await audit(c, u.id, 'portal_transfer', 'transaction', txOut.id, {
        from: fromRow.account_number,
        to: toRow.account_number,
        amount,
      });
      await c.query('COMMIT');
      res.status(201).json({ ok: true, transaction: txOut });
    } catch (e) {
      await c.query('ROLLBACK');
      throw e;
    } finally {
      c.release();
    }
  })
);

coreRouter.post(
  '/portal/kyc-upload',
  auth('member'),
  wrap(async (req, res) => {
    const u = me(req);
    if (!u.member_id) throw new HttpError('Member profile not linked', 404);
    const { kyc_photo_url, kyc_doc_url } = req.body || {};
    const valid = (v: unknown) =>
      v === undefined ||
      v === null ||
      (typeof v === 'string' &&
        /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(v) &&
        v.length <= 350000);
    if (!valid(kyc_photo_url) || !valid(kyc_doc_url) || (!kyc_photo_url && !kyc_doc_url)) {
      throw new HttpError('Please capture a valid photo or KYC document (max ~250 KB)');
    }
    const r = await pool.query(
      `UPDATE members
       SET kyc_photo_url = COALESCE($1, kyc_photo_url),
           kyc_doc_url = COALESCE($2, kyc_doc_url)
       WHERE id=$3 RETURNING *`,
      [kyc_photo_url ?? null, kyc_doc_url ?? null, u.member_id]
    );
    await audit(pool, u.id, 'portal_kyc_upload', 'member', u.member_id);
    res.json(r.rows[0]);
  })
);

coreRouter.post(
  '/portal/change-password',
  auth('member'),
  wrap(async (req, res) => {
    const u = me(req);
    const { current_password, new_password } = req.body || {};
    if (typeof current_password !== 'string' || typeof new_password !== 'string' || new_password.length < 6 || new_password.length > 128) {
      throw new HttpError('New password must be 6–128 characters');
    }
    const row = (await pool.query('SELECT password_hash FROM users WHERE id=$1', [u.id])).rows[0];
    if (!row || !(await bcrypt.compare(current_password, row.password_hash))) {
      throw new HttpError('Current password is incorrect', 401);
    }
    const hash = await bcrypt.hash(new_password, 12);
    await pool.query('UPDATE users SET password_hash=$1 WHERE id=$2', [hash, u.id]);
    await audit(pool, u.id, 'portal_change_password', 'user', u.id);
    res.json({ ok: true });
  })
);

coreRouter.post(
  '/portal/fd-rd',
  auth('member'),
  wrap(async (req, res) => {
    const u = me(req);
    if (!u.member_id) throw new HttpError('Member profile not linked', 404);
    const { type, tenure_months } = req.body || {};
    const months = Number(tenure_months);
    if (!['fd', 'rd'].includes(type) || !Number.isInteger(months) || months < 3 || months > 120) {
      throw new HttpError('Select FD or RD and a valid tenure (3–120 months)');
    }
    const rate = type === 'fd' ? 7.25 : 6.75;
    const maturityDate = new Date();
    maturityDate.setMonth(maturityDate.getMonth() + months);
    const r = await pool.query(
      `INSERT INTO accounts(member_id, type, balance, interest_rate, tenure_months, maturity_date, branch_id)
       VALUES($1, $2, 0, $3, $4, $5, $6) RETURNING *`,
      [u.member_id, type, rate, months, maturityDate.toISOString().slice(0, 10), u.branch_id]
    );
    await audit(pool, u.id, 'portal_open_fd_rd', 'account', r.rows[0].id, { type, months });
    res.status(201).json(r.rows[0]);
  })
);

// Accounts
coreRouter.get(
  '/accounts',
  auth(),
  wrap(async (req, res) => {
    const u = me(req);
    const canViewAll = ['admin', 'auditor'].includes(u.role);
    const r = await pool.query(
      `SELECT a.*, m.name member_name, m.member_number, b.name branch_name
       FROM accounts a
       JOIN members m ON m.id=a.member_id
       LEFT JOIN branches b ON b.id=a.branch_id
       ${canViewAll ? '' : 'WHERE a.branch_id=$1'}
       ORDER BY a.created_at DESC LIMIT 100`,
      canViewAll ? [] : [u.branch_id]
    );
    res.json(r.rows);
  })
);

coreRouter.post(
  '/accounts',
  auth('officer', 'manager', 'admin'),
  wrap(async (req, res) => {
    const u = me(req);
    const {
      member_id,
      type,
      interest_rate,
      tenure_months,
      joint_holder_name,
      opening_balance,
    } = req.body;
    if (!member_id || !['savings', 'current', 'fd', 'rd', 'pigmy'].includes(type)) {
      throw new HttpError('Valid member_id and account type are required');
    }
    const rawOpening = opening_balance === undefined || opening_balance === '' ? 0 : Number(opening_balance);
    if (!Number.isFinite(rawOpening) || rawOpening < 0) {
      throw new HttpError('Opening balance must be a valid non-negative number');
    }
    const rate = Number(interest_rate) || (type === 'fd' ? 7.5 : type === 'rd' ? 7.0 : 4.0);
    const tenure = tenure_months ? Number(tenure_months) : null;
    const matDate =
      tenure && ['fd', 'rd'].includes(type)
        ? new Date(Date.now() + tenure * 30 * 86400000).toISOString().slice(0, 10)
        : null;
    const bal = Math.round(rawOpening * 100);
    const r = await pool.query(
      `INSERT INTO accounts(member_id,type,balance,interest_rate,tenure_months,maturity_date,joint_holder_name,branch_id)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [
        member_id,
        type,
        bal,
        rate,
        tenure,
        matDate,
        joint_holder_name || null,
        u.branch_id,
      ]
    );
    await audit(pool, u.id, 'create', 'account', r.rows[0].id, {
      type,
      opening_balance: bal,
    });
    res.status(201).json(r.rows[0]);
  })
);

coreRouter.post(
  '/accounts/:id/status',
  auth('manager', 'admin'),
  wrap(async (req, res) => {
    const u = me(req);
    const { status } = req.body;
    if (!['active', 'frozen', 'closed'].includes(status)) {
      throw new HttpError('Invalid status');
    }
    const r = await pool.query(
      'UPDATE accounts SET status=$1, closed_at=CASE WHEN $1=\'closed\' THEN now() ELSE closed_at END WHERE id=$2 RETURNING *',
      [status, req.params.id]
    );
    if (!r.rows.length) throw new HttpError('Account not found', 404);
    await audit(pool, u.id, `account_${status}`, 'account', req.params.id);
    res.json(r.rows[0]);
  })
);

coreRouter.post(
  '/accounts/:id/interest',
  auth('manager', 'accountant', 'admin'),
  wrap(async (req, res) => {
    const u = me(req);
    const a = (
      await pool.query('SELECT * FROM accounts WHERE id=$1', [req.params.id])
    ).rows[0];
    if (!a || a.status !== 'active') throw new HttpError('Account must be active');
    const monthlyInterest = Math.round((a.balance * (Number(a.interest_rate) / 100)) / 12);
    if (monthlyInterest <= 0) throw new HttpError('Balance too low for interest credit');
    await pool.query('UPDATE accounts SET balance=balance+$1 WHERE id=$2', [
      monthlyInterest,
      a.id,
    ]);
    await audit(pool, u.id, 'interest_credit', 'account', a.id, {
      amount: monthlyInterest,
    });
    res.json({ credited: monthlyInterest });
  })
);

coreRouter.get(
  '/accounts/:id/statement',
  auth(),
  wrap(async (req, res) => {
    const u = me(req);
    if (u.role === 'member') {
      const own = await pool.query(
        'SELECT id FROM accounts WHERE id=$1 AND member_id=$2',
        [req.params.id, u.member_id]
      );
      if (!own.rows.length) throw new HttpError('Forbidden', 403);
    }
    const r = await pool.query(
      `SELECT t.*, u.name maker FROM transactions t
       LEFT JOIN users u ON u.id=t.maker_id
       WHERE t.account_id=$1 ORDER BY t.created_at DESC LIMIT 50`,
      [req.params.id]
    );
    res.json(r.rows);
  })
);

// Transactions & Teller
coreRouter.get(
  '/transactions',
  auth(),
  wrap(async (_req, res) => {
    const r = await pool.query(
      `SELECT t.*, a.account_number, m.name member_name, u.name maker
       FROM transactions t
       JOIN accounts a ON a.id=t.account_id
       JOIN members m ON m.id=a.member_id
       JOIN users u ON u.id=t.maker_id
       ORDER BY t.created_at DESC LIMIT 100`
    );
    res.json(r.rows);
  })
);

coreRouter.post(
  '/transactions',
  auth('cashier', 'officer'),
  wrap(async (req, res) => {
    const u = me(req);
    const { account_id, type, description } = req.body;
    const rawAmount = Number(req.body.amount);
    const amount = Number.isFinite(rawAmount) ? Math.round(rawAmount * 100) : NaN;
    if (!account_id || !Number.isSafeInteger(amount) || !(amount > 0) || !['deposit', 'withdrawal'].includes(type)) {
      throw new HttpError('Enter a valid account, amount, and type');
    }
    if (amount > 50000000) {
      throw new HttpError('Single teller transaction limit (₹5,00,000) exceeded');
    }
    const a = await pool.query('SELECT status, balance FROM accounts WHERE id=$1', [
      account_id,
    ]);
    if (a.rows[0]?.status !== 'active') throw new HttpError('Account is not active');
    if (type === 'withdrawal' && a.rows[0].balance < amount) {
      throw new HttpError('Insufficient account balance');
    }
    const r = await pool.query(
      'INSERT INTO transactions(account_id,type,amount,description,maker_id) VALUES($1,$2,$3,$4,$5) RETURNING *',
      [account_id, type, amount, description || null, u.id]
    );
    await audit(pool, u.id, 'create', 'transaction', r.rows[0].id, {
      type,
      amount,
    });
    res.status(201).json(r.rows[0]);
  })
);

coreRouter.post(
  '/transactions/:id/:decision',
  auth('manager', 'admin'),
  wrap(async (req, res) => {
    const u = me(req);
    const d = req.params.decision;
    if (!['approve', 'reject', 'reverse'].includes(d)) throw new HttpError('Bad decision');
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      const t = (
        await c.query('SELECT * FROM transactions WHERE id=$1 FOR UPDATE', [
          req.params.id,
        ])
      ).rows[0];
      if (!t) throw new HttpError('Transaction not found', 404);
      if (d === 'reverse') {
        if (t.status !== 'posted') throw new HttpError('Only posted transactions can be reversed');
        const acct = (
          await c.query('SELECT balance FROM accounts WHERE id=$1 FOR UPDATE', [t.account_id])
        ).rows[0];
        if (!acct) throw new HttpError('Account not found', 404);
        const revDelta = t.type === 'deposit' ? -t.amount : t.amount;
        if (acct.balance + revDelta < 0) {
          throw new HttpError('Insufficient account balance to reverse deposit');
        }
        await c.query('UPDATE accounts SET balance=balance+$1 WHERE id=$2', [
          revDelta,
          t.account_id,
        ]);
        await c.query(
          `UPDATE chart_of_accounts SET balance=balance+$1 WHERE code=$2`,
          [revDelta, '1001']
        );
        await c.query(
          `UPDATE chart_of_accounts SET balance=balance+$1 WHERE code=$2`,
          [revDelta, '2001']
        );
        await c.query('UPDATE transactions SET status=\'rejected\' WHERE id=$1', [
          t.id,
        ]);
        await audit(c, u.id, 'reverse', 'transaction', t.id, { amount: t.amount });
        await c.query('COMMIT');
        return res.json({ ok: true });
      }
      if (t.status !== 'pending') throw new HttpError('Request is not pending');
      if (t.maker_id === u.id) {
        throw new HttpError('Maker cannot approve their own entry');
      }
      if (d === 'approve') {
        const delta = t.type === 'deposit' ? t.amount : -t.amount;
        await c.query('UPDATE accounts SET balance=balance+$1 WHERE id=$2', [
          delta,
          t.account_id,
        ]);
        const dr =
          t.type === 'deposit'
            ? ['Cash in Hand', t.amount, 0]
            : ['Member Deposits', t.amount, 0];
        const cr =
          t.type === 'deposit'
            ? ['Member Deposits', 0, t.amount]
            : ['Cash in Hand', 0, t.amount];
        for (const l of [dr, cr]) {
          await c.query(
            'INSERT INTO vouchers(txn_id,gl_account,debit,credit) VALUES($1,$2,$3,$4)',
            [t.id, ...l]
          );
        }
        await c.query(
          `UPDATE chart_of_accounts SET balance=balance+$1 WHERE code=$2`,
          [t.type === 'deposit' ? t.amount : -t.amount, '1001']
        );
        await c.query(
          `UPDATE chart_of_accounts SET balance=balance+$1 WHERE code=$2`,
          [t.type === 'deposit' ? t.amount : -t.amount, '2001']
        );
      }
      await c.query(
        'UPDATE transactions SET status=$1,checker_id=$2 WHERE id=$3',
        [d === 'approve' ? 'posted' : 'rejected', u.id, t.id]
      );
      await audit(c, u.id, d, 'transaction', t.id, { amount: t.amount });
      await c.query('COMMIT');
      res.json({ ok: true });
    } catch (e) {
      await c.query('ROLLBACK');
      throw e;
    } finally {
      c.release();
    }
  })
);

// Loans
coreRouter.get(
  '/loans',
  auth(),
  wrap(async (_req, res) => {
    const r = await pool.query(
      `SELECT l.*, m.name member_name, m.member_number
       FROM loans l JOIN members m ON m.id=l.member_id
       ORDER BY l.created_at DESC LIMIT 100`
    );
    res.json(r.rows);
  })
);

coreRouter.post(
  '/loans/eligibility',
  auth(),
  wrap(async (req, res) => {
    const monthlyIncome = Number(req.body.monthly_income || 0);
    const existingEmi = Number(req.body.existing_emi || 0);
    const rate = Number(req.body.rate || 10.5) / 1200;
    const months = Number(req.body.months || 36);
    const maxEmi = Math.max(0, monthlyIncome * 0.5 - existingEmi);
    const maxPrincipal =
      rate > 0
        ? Math.round(
            (maxEmi * (Math.pow(1 + rate, months) - 1)) /
              (rate * Math.pow(1 + rate, months))
          )
        : 0;
    res.json({ maxEmi: Math.round(maxEmi), maxPrincipal });
  })
);

coreRouter.post(
  '/loans',
  auth('officer', 'manager', 'admin'),
  wrap(async (req, res) => {
    const u = me(req);
    const { member_id, product, months } = req.body;
    const P = Math.round(Number(req.body.principal) * 100);
    const R = Number(req.body.rate) / 1200;
    const n = Number(months);
    if (!(P > 0 && n > 0 && R > 0)) {
      throw new HttpError('Principal, rate and tenure must be positive');
    }
    const emi = Math.round(
      (P * R * Math.pow(1 + R, n)) / (Math.pow(1 + R, n) - 1)
    );
    const r = await pool.query(
      'INSERT INTO loans(member_id,product,principal,rate,months,emi,maker_id) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *',
      [member_id, product, P, req.body.rate, n, emi, u.id]
    );
    await audit(pool, u.id, 'create', 'loan', r.rows[0].id, { P, emi, product });
    res.status(201).json(r.rows[0]);
  })
);

coreRouter.post(
  '/loans/:id/:decision',
  auth('manager', 'admin'),
  wrap(async (req, res) => {
    const u = me(req);
    const act = req.params.decision;
    if (!['approve', 'reject', 'disburse', 'npa'].includes(act)) {
      throw new HttpError('Bad decision');
    }
    if (act === 'disburse') {
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        const l = (await c.query('SELECT * FROM loans WHERE id=$1 FOR UPDATE', [req.params.id])).rows[0];
        if (!l) throw new HttpError('Loan not found', 404);
        if (l.status !== 'sanctioned') throw new HttpError('Loan must be sanctioned first');
        if (l.disbursed_at) throw new HttpError('Loan has already been disbursed');
        await c.query('UPDATE loans SET disbursed_at=now() WHERE id=$1', [l.id]);
        await c.query('UPDATE chart_of_accounts SET balance=balance+$1 WHERE code=\'1101\'', [l.principal]);
        await audit(c, u.id, 'disburse', 'loan', l.id);
        await c.query('COMMIT');
        return res.json({ ok: true });
      } catch (err) {
        await c.query('ROLLBACK');
        throw err;
      } finally {
        c.release();
      }
    }
    const l = (await pool.query('SELECT * FROM loans WHERE id=$1', [req.params.id]))
      .rows[0];
    if (!l) throw new HttpError('Loan not found', 404);
    if (act === 'npa') {
      const next = l.npa_status === 'npa' ? 'standard' : 'npa';
      await pool.query('UPDATE loans SET npa_status=$1 WHERE id=$2', [next, l.id]);
      await audit(pool, u.id, `npa_${next}`, 'loan', l.id);
      return res.json({ ok: true, npa_status: next });
    }
    const d = act === 'approve' ? 'sanctioned' : 'rejected';
    if (l.status !== 'pending') throw new HttpError('Loan is not pending');
    if (l.maker_id === u.id) throw new HttpError('Maker cannot approve their own entry');
    await pool.query('UPDATE loans SET status=$1,checker_id=$2 WHERE id=$3', [
      d,
      u.id,
      l.id,
    ]);
    await audit(pool, u.id, d, 'loan', l.id);
    res.json({ ok: true });
  })
);

coreRouter.get(
  '/loans/:id/schedule',
  auth(),
  wrap(async (req, res) => {
    const u = me(req);
    const l = (await pool.query('SELECT * FROM loans WHERE id=$1', [req.params.id]))
      .rows[0];
    if (!l) throw new HttpError('Loan not found', 404);
    if (u.role === 'member' && l.member_id !== u.member_id) {
      throw new HttpError('Forbidden', 403);
    }
    let bal = l.principal;
    const r = l.rate / 1200;
    const out = [];
    for (let i = 1; i <= l.months; i++) {
      const int = Math.round(bal * r);
      const pr = i === l.months ? bal : l.emi - int;
      bal -= pr;
      out.push({ no: i, principal: pr, interest: int, balance: Math.max(0, bal) });
    }
    res.json(out);
  })
);

// Pigmy & Daily Collection Agent Mode
coreRouter.get(
  '/pigmy/accounts',
  auth(),
  wrap(async (req, res) => {
    const u = me(req);
    const canViewAll = ['admin', 'auditor'].includes(u.role);
    const branchFilter = canViewAll ? '' : ' AND a.branch_id=$1';
    const r = await pool.query(
      `SELECT a.id, a.account_number, a.type, a.balance, a.status,
              m.name AS member_name, m.phone AS member_phone, m.member_number,
              COALESCE((
                SELECT SUM(t.amount) FROM transactions t
                WHERE t.account_id = a.id
                  AND t.type = 'deposit'
                  AND t.status = 'posted'
                  AND t.created_at::date = current_date
              ), 0)::bigint AS collected_today
       FROM accounts a
       JOIN members m ON m.id = a.member_id
       WHERE a.type IN ('pigmy', 'rd') AND a.status = 'active'${branchFilter}
       ORDER BY m.name ASC`,
      canViewAll ? [] : [u.branch_id]
    );
    res.json(r.rows);
  })
);

coreRouter.post(
  '/pigmy/collect',
  auth('cashier', 'officer', 'manager', 'admin'),
  wrap(async (req, res) => {
    const u = me(req);
    const { account_id, note } = req.body || {};
    const rawAmount = Number(req.body?.amount);
    const amount = Number.isFinite(rawAmount) ? Math.round(rawAmount * 100) : NaN;
    if (!account_id || !Number.isSafeInteger(amount) || !(amount > 0) || amount > 5000000) {
      throw new HttpError('Enter a valid Pigmy/RD account and collection amount (₹1 – ₹50,000)');
    }
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      const acct = (
        await c.query(
          `SELECT a.*, m.name AS member_name, m.phone AS member_phone
           FROM accounts a JOIN members m ON m.id = a.member_id
           WHERE a.id=$1 FOR UPDATE`,
          [account_id]
        )
      ).rows[0];
      if (!acct) throw new HttpError('Account not found', 404);
      if (acct.status !== 'active') throw new HttpError('Account is not active');
      if (!['pigmy', 'rd'].includes(acct.type)) {
        throw new HttpError('Daily collection is only for Pigmy or RD accounts');
      }
      const desc = note?.trim()
        ? `Pigmy collection: ${note.trim()}`
        : `Pigmy daily collection (${acct.type.toUpperCase()})`;
      const txn = (
        await c.query(
          `INSERT INTO transactions(account_id, type, amount, description, maker_id, checker_id, status)
           VALUES($1, 'deposit', $2, $3, $4, $4, 'posted') RETURNING *`,
          [account_id, amount, desc, u.id]
        )
      ).rows[0];
      const updated = (
        await c.query(
          'UPDATE accounts SET balance = balance + $1 WHERE id = $2 RETURNING balance',
          [amount, account_id]
        )
      ).rows[0];
      await c.query(
        `INSERT INTO vouchers(txn_id, gl_account, debit, credit)
         VALUES($1, 'Cash', $2, 0), ($1, 'Deposits', 0, $2)`,
        [txn.id, amount]
      );
      await audit(c, u.id, 'pigmy_collect', 'transaction', txn.id, {
        account_id,
        amount,
        balance: updated.balance,
      });
      await c.query('COMMIT');
      res.status(201).json({
        ...txn,
        account_number: acct.account_number,
        member_name: acct.member_name,
        member_phone: acct.member_phone,
        new_balance: updated.balance,
      });
    } catch (e) {
      await c.query('ROLLBACK');
      throw e;
    } finally {
      c.release();
    }
  })
);

// Audit
coreRouter.get(
  '/audit-events',
  auth('auditor', 'admin', 'manager'),
  wrap(async (_req, res) => {
    const r = await pool.query(
      'SELECT e.*, u.name actor FROM audit_events e LEFT JOIN users u ON u.id=e.actor_id ORDER BY e.id DESC LIMIT 200'
    );
    res.json(r.rows);
  })
);
