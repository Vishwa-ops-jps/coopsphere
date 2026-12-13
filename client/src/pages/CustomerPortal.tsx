import { useEffect, useState } from 'react';
import { api, Chip, EmptyRow, inr, Row } from '../api';
import { openPrintableDocument } from '../utils/printDoc';

type PortalData = {
  profile: Row;
  accounts: Row[];
  transactions: Row[];
  loans: Row[];
};

export function CustomerPortal() {
  const [data, setData] = useState<PortalData | null>(null);
  const [err, setErr] = useState('');
  const [stmt, setStmt] = useState<Row[] | null>(null);
  const [stmtAcct, setStmtAcct] = useState<Row | null>(null);
  const [sch, setSch] = useState<Row[]>([]);
  const [schLoan, setSchLoan] = useState<Row | null>(null);

  useEffect(() => {
    api('/portal/me')
      .then(setData)
      .catch((x: any) => setErr(x.message));
  }, []);

  if (err) return <div className="err" role="alert">{err}</div>;
  if (!data) return <p>Loading your banking profile...</p>;

  const { profile, accounts, transactions, loans } = data;
  const totalBalance = accounts.reduce((sum, a) => sum + Number(a.balance || 0), 0);

  return (
    <>
      <div className="eyebrow">CUSTOMER SELF-SERVICE PORTAL</div>
      <h2>Welcome, {profile.name}</h2>
      <p className="muted">
        Member No: <b>{profile.member_number}</b> · Branch: <b>{profile.branch_name || 'Head Office'}</b> · KYC:{' '}
        <Chip s={profile.kyc_status} />
      </p>

      <div className="cards">
        <div className="card">
          Total Balance
          <b>{inr(totalBalance)}</b>
        </div>
        <div className="card">
          My Accounts
          <b>{accounts.length}</b>
        </div>
        <div className="card">
          My Loans
          <b>{loans.length}</b>
        </div>
        <div className="card">
          Recent Transactions
          <b>{transactions.length}</b>
        </div>
      </div>

      <div className="panel">
        <h3>My Accounts</h3>
        <table>
          <thead>
            <tr>
              <th>Account No.</th>
              <th>Type</th>
              <th>Rate</th>
              <th className="num">Balance</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {!accounts.length && <EmptyRow cols={6} msg="No accounts opened yet." />}
            {accounts.map((a) => (
              <tr key={a.id}>
                <td>{a.account_number}</td>
                <td>{String(a.type).toUpperCase()}</td>
                <td>{a.interest_rate}%</td>
                <td className="num">{inr(a.balance)}</td>
                <td><Chip s={a.status} /></td>
                <td>
                  <button
                    className="btn sm"
                    onClick={() => {
                      setStmtAcct(a);
                      api(`/accounts/${a.id}/statement`).then(setStmt);
                    }}
                  >
                    Passbook
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {stmt && (
        <div className="panel">
          <div className="top-row">
            <h3>Passbook {stmtAcct ? `— ${stmtAcct.account_number}` : ''}</h3>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                className="btn sm alt"
                onClick={() =>
                  openPrintableDocument({
                    title: 'Customer Account Passbook',
                    subtitle: stmtAcct ? `${profile.name} · ${stmtAcct.account_number}` : undefined,
                    summaryPairs: stmtAcct
                      ? [
                          ['Member No.', profile.member_number],
                          ['Account No.', stmtAcct.account_number],
                          ['Balance', inr(stmtAcct.balance)],
                          ['Status', String(stmtAcct.status).toUpperCase()],
                        ]
                      : undefined,
                    columns: [
                      { header: 'Date' },
                      { header: 'Type' },
                      { header: 'Amount', align: 'right' },
                      { header: 'Description' },
                      { header: 'Status' },
                    ],
                    rows: stmt.map((t) => [
                      new Date(t.created_at).toLocaleString(),
                      String(t.type).toUpperCase(),
                      inr(t.amount),
                      t.description || '—',
                      String(t.status).toUpperCase(),
                    ]),
                  })
                }
              >
                PDF / Print Passbook
              </button>
              <button className="btn sm no" onClick={() => { setStmt(null); setStmtAcct(null); }}>
                Close
              </button>
            </div>
          </div>
          <table>
            <thead>
              <tr><th>Date</th><th>Type</th><th className="num">Amount</th><th>Description</th><th>Status</th></tr>
            </thead>
            <tbody>
              {stmt.map((t) => (
                <tr key={t.id}>
                  <td>{new Date(t.created_at).toLocaleString()}</td>
                  <td>{t.type}</td>
                  <td className="num">{inr(t.amount)}</td>
                  <td>{t.description || '—'}</td>
                  <td><Chip s={t.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="panel">
        <h3>My Loans &amp; EMI</h3>
        <table>
          <thead>
            <tr>
              <th>Product</th>
              <th className="num">Principal</th>
              <th className="num">Monthly EMI</th>
              <th className="num">Paid</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {!loans.length && <EmptyRow cols={6} msg="No loans found." />}
            {loans.map((l) => (
              <tr key={l.id}>
                <td>{String(l.product).toUpperCase()}</td>
                <td className="num">{inr(l.principal)}</td>
                <td className="num">{inr(l.emi)}</td>
                <td className="num">{inr(l.paid_amount)}</td>
                <td><Chip s={l.status} /></td>
                <td>
                  <button
                    className="btn sm"
                    onClick={() => {
                      setSchLoan(l);
                      api(`/loans/${l.id}/schedule`).then(setSch);
                    }}
                  >
                    EMI Schedule
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {sch.length > 0 && (
        <div className="panel">
          <div className="top-row">
            <h3>EMI Repayment Schedule {schLoan ? `— ${String(schLoan.product).toUpperCase()}` : ''}</h3>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                className="btn sm alt"
                onClick={() =>
                  openPrintableDocument({
                    title: 'Loan EMI Repayment Schedule',
                    subtitle: `${profile.name} (${profile.member_number})`,
                    summaryPairs: schLoan
                      ? [
                          ['Principal', inr(schLoan.principal)],
                          ['Monthly EMI', inr(schLoan.emi)],
                          ['Tenure', `${schLoan.months} months @ ${schLoan.rate}% p.a.`],
                        ]
                      : undefined,
                    columns: [
                      { header: 'Month #' },
                      { header: 'Principal', align: 'right' },
                      { header: 'Interest', align: 'right' },
                      { header: 'Balance', align: 'right' },
                    ],
                    rows: sch.map((s) => [s.no, inr(s.principal), inr(s.interest), inr(s.balance)]),
                  })
                }
              >
                PDF / Print Schedule
              </button>
              <button className="btn sm no" onClick={() => { setSch([]); setSchLoan(null); }}>
                Close
              </button>
            </div>
          </div>
          <table>
            <thead><tr><th>#</th><th className="num">Principal</th><th className="num">Interest</th><th className="num">Balance</th></tr></thead>
            <tbody>
              {sch.map((s) => (
                <tr key={s.no}>
                  <td>{s.no}</td>
                  <td className="num">{inr(s.principal)}</td>
                  <td className="num">{inr(s.interest)}</td>
                  <td className="num">{inr(s.balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="panel">
        <h3>Recent Transactions</h3>
        <table>
          <thead>
            <tr><th>Date</th><th>Account</th><th>Type</th><th className="num">Amount</th><th>Status</th><th /></tr>
          </thead>
          <tbody>
            {!transactions.length && <EmptyRow cols={6} msg="No transactions yet." />}
            {transactions.map((t) => (
              <tr key={t.id}>
                <td>{new Date(t.created_at).toLocaleString()}</td>
                <td>{t.account_number}</td>
                <td>{String(t.type).toUpperCase()}</td>
                <td className="num">{inr(t.amount)}</td>
                <td><Chip s={t.status} /></td>
                <td>
                  <button
                    className="btn sm"
                    onClick={() =>
                      openPrintableDocument({
                        title: 'Transaction Receipt',
                        subtitle: `Txn ID: ${t.id}`,
                        summaryPairs: [
                          ['Member', `${profile.name} (${profile.member_number})`],
                          ['Account Number', t.account_number],
                          ['Type', String(t.type).toUpperCase()],
                          ['Amount', inr(t.amount)],
                          ['Status', String(t.status).toUpperCase()],
                          ['Date', new Date(t.created_at).toLocaleString()],
                        ],
                      })
                    }
                  >
                    PDF Receipt
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
