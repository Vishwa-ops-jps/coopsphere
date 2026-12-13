import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { API_BASE, api, Chip, EmptyRow, fd, getToken, inr, Row, useList } from '../api';
import { openPrintableDocument } from '../utils/printDoc';

export function Accounting({ role }: { role: string }) {
  const [data, setData] = useState<Row | null>(null);
  const [journals, loadJournals] = useList('/accounting/journals');
  const [err, setErr] = useState('');

  const load = () => api('/accounting/statements').then(setData).catch(() => {});
  useEffect(() => { load(); }, []);

  if (!data) return <p>Loading accounting...</p>;

  return (
    <>
      <h2>Accounting & General Ledger</h2>
      <div className="cards">
        <div className="card g1">Total Assets<b>{inr(data.balanceSheet.assets)}</b></div>
        <div className="card g2">Total Liabilities<b>{inr(data.balanceSheet.liabilities)}</b></div>
        <div className="card g3">Share Capital / Equity<b>{inr(data.balanceSheet.equity)}</b></div>
        <div className="card g4">Net Profit (YTD)<b>{inr(data.pnl.netProfit)}</b></div>
      </div>

      {['accountant', 'manager', 'admin'].includes(role) && (
        <form
          className="panel row"
          onSubmit={async (e) => {
            const f = fd(e);
            const form = e.currentTarget as HTMLFormElement;
            try {
              await api('/accounting/journals', 'POST', f);
              setErr('');
              form.reset();
              load();
              loadJournals();
            } catch (x: any) {
              setErr(x.message);
            }
          }}
        >
          <label>
            Debit Account
            <select name="debit_code">
              {data.coa.map((c: Row) => (
                <option key={c.code} value={c.code}>{c.code} · {c.name}</option>
              ))}
            </select>
          </label>
          <label>
            Credit Account
            <select name="credit_code">
              {data.coa.map((c: Row) => (
                <option key={c.code} value={c.code}>{c.code} · {c.name}</option>
              ))}
            </select>
          </label>
          <label>Amount (₹)<input name="amount" type="number" min="1" step="0.01" required /></label>
          <label>Narration<input name="narration" required /></label>
          <button className="btn">+ Post Journal Entry</button>
          {err && <div className="err">{err}</div>}
        </form>
      )}

      <div className="grid-2">
        <div className="panel">
          <h3>Chart of Accounts & Trial Balance</h3>
          <table>
            <thead><tr><th>Code</th><th>Account</th><th>Category</th><th className="num">Balance</th></tr></thead>
            <tbody>
              {data.coa.map((c: Row) => (
                <tr key={c.code}>
                  <td>{c.code}</td><td>{c.name}</td><td>{c.category}</td><td className="num">{inr(c.balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="panel">
          <h3>Recent Journal Entries</h3>
          <table>
            <thead><tr><th>Date</th><th>Narration</th><th>By</th></tr></thead>
            <tbody>
              {!journals.length && <EmptyRow cols={3} msg="No journal entries posted yet." />}
              {journals.map((j) => (
                <tr key={j.id}>
                  <td>{new Date(j.created_at).toLocaleDateString()}</td>
                  <td>{j.narration}</td>
                  <td>{j.actor || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

export function Payments({ role }: { role: string }) {
  const [rows, load] = useList('/payments');
  const [ms] = useList('/members');
  const [loans] = useList('/loans');
  const [accounts] = useList('/accounts');
  const [err, setErr] = useState('');
  const [upiId, setUpiId] = useState('shrichidambaram@sbi');
  const [upiAmount, setUpiAmount] = useState('500');
  const [upiNote, setUpiNote] = useState('Loan EMI / Deposit');
  const [qrDataUrl, setQrDataUrl] = useState('');

  const upiUri =
    `upi://pay?pa=${encodeURIComponent(upiId.trim())}` +
    `&pn=${encodeURIComponent('Shri Chidambara Bank')}` +
    (Number(upiAmount) > 0 ? `&am=${encodeURIComponent(String(Number(upiAmount).toFixed(2)))}` : '') +
    `&cu=INR&tn=${encodeURIComponent(upiNote.trim() || 'Bank Collection')}`;

  useEffect(() => {
    if (!upiId.trim()) {
      setQrDataUrl('');
      return;
    }
    QRCode.toDataURL(upiUri, { width: 220, margin: 2 })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''));
  }, [upiUri, upiId]);

  return (
    <>
      <h2>Payments & Collections (UPI / NEFT / RTGS / IMPS / Cash)</h2>
      <p className="muted">
        Payment submissions remain pending until settlement is verified; they do not change account balances or loan repayments.
      </p>
      <div className="panel">
        <h3>Collect via UPI QR Code</h3>
        <div className="row" style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'center' }}>
          <div style={{ flex: '1 1 240px', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <label>
              Bank / Merchant UPI ID
              <input value={upiId} onChange={(e) => setUpiId(e.target.value)} placeholder="bank@upi" />
            </label>
            <label>
              Amount (₹)
              <input type="number" min="1" step="0.01" value={upiAmount} onChange={(e) => setUpiAmount(e.target.value)} />
            </label>
            <label>
              Reference / Note
              <input value={upiNote} onChange={(e) => setUpiNote(e.target.value)} placeholder="Loan EMI / Member No." />
            </label>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <a className="btn sm alt" href={upiUri} style={{ textDecoration: 'none' }}>
                Open UPI App
              </a>
              {qrDataUrl && (
                <a className="btn sm" href={qrDataUrl} download="shri-chidambara-upi-qr.png" style={{ textDecoration: 'none' }}>
                  Download QR
                </a>
              )}
            </div>
          </div>
          {qrDataUrl && (
            <div style={{ textAlign: 'center', padding: 12, border: '1.5px solid #082F68', borderRadius: 12, background: '#fff' }}>
              <img src={qrDataUrl} alt="UPI Payment QR Code" style={{ width: 180, height: 180, display: 'block' }} />
              <div style={{ fontSize: 12, fontWeight: 700, color: '#082F68', marginTop: 6 }}>
                Scan &amp; Pay ₹{Number(upiAmount || 0).toFixed(2)}
              </div>
              <div className="muted" style={{ margin: 0, fontSize: 11 }}>{upiId}</div>
            </div>
          )}
        </div>
      </div>
      {['cashier', 'officer', 'manager', 'admin'].includes(role) && (
        <form
          className="panel row"
          onSubmit={async (e) => {
            const f = fd(e);
            const form = e.currentTarget as HTMLFormElement;
            try {
              await api('/payments', 'POST', f);
              setErr('');
              form.reset();
              load();
            } catch (x: any) {
              setErr(x.message);
            }
          }}
        >
          <label>
            Member
            <select name="member_id">
              {ms.map((m) => <option key={m.id} value={m.id}>{m.member_number} · {m.name}</option>)}
            </select>
          </label>
          <label>
            Purpose
            <select name="purpose">
              <option value="emi">Loan EMI</option>
              <option value="deposit">Deposit Collection</option>
              <option value="fee">Service Fee</option>
            </select>
          </label>
          <label>
            Channel
            <select name="channel">
              {['UPI', 'NEFT', 'RTGS', 'IMPS', 'Cash', 'Cheque'].map((c) => <option key={c}>{c}</option>)}
            </select>
          </label>
          <label>
            Loan (if EMI)
            <select name="loan_id">
              <option value="">—</option>
              {loans.map((l) => <option key={l.id} value={l.id}>{l.member_name} · {l.product}</option>)}
            </select>
          </label>
          <label>
            Account (if Deposit)
            <select name="account_id">
              <option value="">—</option>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.account_number} · {a.member_name}</option>)}
            </select>
          </label>
          <label>Amount (₹)<input name="amount" type="number" min="1" step="0.01" required /></label>
          <button className="btn">+ Record Payment</button>
          {err && <div className="err">{err}</div>}
        </form>
      )}
      <div className="panel">
        <table>
          <thead><tr><th>Ref</th><th>Member</th><th>Purpose</th><th>Channel</th><th className="num">Amount</th><th>Status</th><th>Date</th></tr></thead>
          <tbody>
            {!rows.length && <EmptyRow cols={7} msg="No payment submissions recorded yet." />}
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{r.reference_no}</td>
                <td>{r.member_name || '—'}</td>
                <td>{r.purpose.toUpperCase()}</td>
                <td>{r.channel}</td>
                <td className="num">{inr(r.amount)}</td>
                <td><Chip s={r.status === 'completed' ? 'active' : 'pending'} /></td>
                <td>{new Date(r.created_at).toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function Branches({ role }: { role: string }) {
  const [rows, load] = useList('/branches');
  const [err, setErr] = useState('');

  return (
    <>
      <h2>Branch Management</h2>
      {['admin', 'manager'].includes(role) && (
        <form
          className="panel row"
          onSubmit={async (e) => {
            const f = fd(e);
            const form = e.currentTarget as HTMLFormElement;
            try {
              await api('/branches', 'POST', f);
              setErr('');
              form.reset();
              load();
            } catch (x: any) {
              setErr(x.message);
            }
          }}
        >
          <label>Code<input name="code" placeholder="BR03" required /></label>
          <label>Branch Name<input name="name" required /></label>
          <label>City<input name="city" defaultValue="Bengaluru" /></label>
          <label>IFSC<input name="ifsc" defaultValue="COOP0000003" /></label>
          <button className="btn">+ Add Branch</button>
          {err && <div className="err">{err}</div>}
        </form>
      )}
      <div className="panel">
        <table>
          <thead><tr><th>Code</th><th>Name</th><th>City</th><th>IFSC</th><th>Members</th><th>Accounts</th><th className="num">Deposits</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{r.code}</td><td>{r.name}</td><td>{r.city}</td><td>{r.ifsc}</td>
                <td>{r.member_count}</td><td>{r.account_count}</td><td className="num">{inr(r.total_deposits)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function HR({ role }: { role: string }) {
  const [data, setData] = useState<{ employees: Row[]; leaves: Row[] }>({ employees: [], leaves: [] });
  const [err, setErr] = useState('');
  const load = () => api('/hr/employees').then(setData).catch(() => {});
  useEffect(() => { load(); }, []);

  return (
    <>
      <h2>Employee & HR Management</h2>
      {['admin', 'manager'].includes(role) && (
        <form
          className="panel row"
          onSubmit={async (e) => {
            const f = fd(e);
            const form = e.currentTarget as HTMLFormElement;
            try {
              await api('/hr/employees', 'POST', f);
              setErr('');
              form.reset();
              load();
            } catch (x: any) {
              setErr(x.message);
            }
          }}
        >
          <label>Emp Code<input name="emp_code" placeholder="EMP-104" required /></label>
          <label>Name<input name="name" required /></label>
          <label>Department<input name="department" required /></label>
          <label>Designation<input name="designation" required /></label>
          <label>Monthly Salary (₹)<input name="salary" type="number" required /></label>
          <button className="btn">+ Add Employee</button>
          {err && <div className="err">{err}</div>}
        </form>
      )}
      <div className="grid-2">
        <div className="panel">
          <h3>Staff Directory & Payroll</h3>
          <table>
            <thead><tr><th>Code</th><th>Name</th><th>Dept</th><th>Role</th><th className="num">Salary</th></tr></thead>
            <tbody>
              {!data.employees.length && <EmptyRow cols={5} msg="No employees added yet." />}
              {data.employees.map((e) => (
                <tr key={e.id}>
                  <td>{e.emp_code}</td><td>{e.name}</td><td>{e.department}</td><td>{e.designation}</td><td className="num">{inr(e.salary)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="panel">
          <h3>Leave Requests</h3>
          <form
            className="row"
            style={{ marginBottom: 12 }}
            onSubmit={async (e) => {
              await api('/hr/leaves', 'POST', fd(e));
              load();
            }}
          >
            <label>
              Staff
              <select name="employee_id">
                {data.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
              </select>
            </label>
            <label>Type<select name="leave_type"><option>Casual</option><option>Sick</option><option>Earned</option></select></label>
            <label>Days<input name="days" type="number" min="1" defaultValue="1" /></label>
            <button className="btn sm">Apply</button>
          </form>
          <table>
            <thead><tr><th>Staff</th><th>Type</th><th>Days</th><th>Status</th><th /></tr></thead>
            <tbody>
              {data.leaves.map((l) => (
                <tr key={l.id}>
                  <td>{l.emp_name}</td><td>{l.leave_type}</td><td>{l.days}</td><td><Chip s={l.status} /></td>
                  <td>
                    {['admin', 'manager'].includes(role) && l.status === 'pending' && (
                      <>
                        <button className="btn sm alt" onClick={() => api(`/hr/leaves/${l.id}/approve`, 'POST').then(load)}>✓</button>{' '}
                        <button className="btn sm no" onClick={() => api(`/hr/leaves/${l.id}/reject`, 'POST').then(load)}>✕</button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

export function Reports() {
  const [data, setData] = useState<Row | null>(null);
  const [exportErr, setExportErr] = useState('');
  const [exported, setExported] = useState<{ kind: string; csv: string; rows: string[][] } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => { api('/reports/summary').then(setData).catch(() => {}); }, []);

  const parseCsvRows = (csv: string): string[][] =>
    csv
      .trim()
      .split(/\r?\n/)
      .map((line) => {
        const out: string[] = [];
        let cur = '';
        let inQ = false;
        for (let i = 0; i < line.length; i++) {
          const ch = line[i];
          if (ch === '"') {
            if (inQ && line[i + 1] === '"') { cur += '"'; i++; }
            else inQ = !inQ;
          } else if (ch === ',' && !inQ) {
            out.push(cur);
            cur = '';
          } else {
            cur += ch;
          }
        }
        out.push(cur);
        return out;
      });

  const downloadCsv = async (kind: string) => {
    setExportErr('');
    setCopied(false);
    try {
      const r = await fetch(`${API_BASE}/reports/export/${kind}`, {
        headers: { Authorization: 'Bearer ' + getToken() },
      });
      if (!r.ok) {
        const msg = 'Failed to export report.';
        setExportErr(msg);
        window.dispatchEvent(new CustomEvent('api:error', { detail: msg }));
        return;
      }
      const csv = await r.text();
      const rows = parseCsvRows(csv);
      setExported({ kind, csv, rows });

      // Trigger file download for desktop/mobile browsers
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `coopsphere-${kind}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch {
      setExportErr('Failed to export report.');
    }
  };

  const shareCsv = async () => {
    if (!exported) return;
    const filename = `coopsphere-${exported.kind}.csv`;
    try {
      const file = new File([exported.csv], filename, { type: 'text/csv' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ title: filename, files: [file] });
        return;
      }
      if (navigator.share) {
        await navigator.share({ title: filename, text: exported.csv });
      }
    } catch {
      // User cancelled share sheet
    }
  };

  if (!data) return <p>Loading reports...</p>;

  return (
    <>
      <h2>Reports & Analytics</h2>
      <div className="panel">
        <h3>Export Reports (CSV / Excel / PDF)</h3>
        <div className="quick-grid">
          <button className="btn sm" onClick={() => downloadCsv('members')}>Export Members CSV</button>
          <button className="btn sm" onClick={() => downloadCsv('accounts')}>Export Accounts CSV</button>
          <button className="btn sm" onClick={() => downloadCsv('transactions')}>Export Transactions CSV</button>
          <button className="btn sm" onClick={() => downloadCsv('loans')}>Export Loans & NPA CSV</button>
        </div>
        {exportErr && <div className="err" role="alert">{exportErr}</div>}
      </div>
      {exported && (
        <div className="panel">
          <div className="top-row">
            <h3>Exported: {exported.kind.toUpperCase()} ({Math.max(0, exported.rows.length - 1)} records)</h3>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {typeof navigator !== 'undefined' && 'share' in navigator && (
                <button className="btn sm alt" onClick={shareCsv}>Share / Save CSV</button>
              )}
              <button
                className="btn sm"
                onClick={() => {
                  const [headers = [], ...bodyRows] = exported.rows;
                  openPrintableDocument({
                    title: `${exported.kind.toUpperCase()} Report`,
                    columns: headers.map((h) => ({ header: h })),
                    rows: bodyRows,
                  });
                }}
              >
                PDF / Print Table
              </button>
              <button
                className="btn sm"
                onClick={async () => {
                  await navigator.clipboard?.writeText(exported.csv);
                  setCopied(true);
                }}
              >
                {copied ? 'Copied!' : 'Copy CSV'}
              </button>
              <button className="btn sm no" onClick={() => setExported(null)}>Close</button>
            </div>
          </div>
          {exported.rows.length > 0 && (
            <table>
              <thead>
                <tr>{exported.rows[0].map((h, i) => <th key={i}>{h}</th>)}</tr>
              </thead>
              <tbody>
                {exported.rows.slice(1, 21).map((r, ri) => (
                  <tr key={ri}>{r.map((cell, ci) => <td key={ci}>{cell}</td>)}</tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
      <div className="grid-2">
        <div className="panel">
          <h3>Accounts by Product</h3>
          <table>
            <thead><tr><th>Type</th><th>Count</th><th className="num">Total Balance</th></tr></thead>
            <tbody>
              {data.accounts.map((a: Row) => (
                <tr key={a.type}><td>{a.type.toUpperCase()}</td><td>{a.count}</td><td className="num">{inr(a.total)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="panel">
          <h3>Loan Portfolio & NPA</h3>
          <table>
            <thead><tr><th>Status</th><th>NPA</th><th>Count</th><th className="num">Principal</th></tr></thead>
            <tbody>
              {data.loans.map((l: Row, i: number) => (
                <tr key={i}><td>{l.status}</td><td>{l.npa_status}</td><td>{l.count}</td><td className="num">{inr(l.total)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

export function Notifications({ role }: { role: string }) {
  const [rows, load] = useList('/notifications');
  const [err, setErr] = useState('');

  return (
    <>
      <h2>Notifications & Communication (SMS / Email / WhatsApp)</h2>
      {['officer', 'manager', 'admin'].includes(role) && (
        <form
          className="panel row"
          onSubmit={async (e) => {
            const f = fd(e);
            const form = e.currentTarget as HTMLFormElement;
            try {
              await api('/notifications', 'POST', f);
              setErr('');
              form.reset();
              load();
            } catch (x: any) {
              setErr(x.message);
            }
          }}
        >
          <label>Channel<select name="channel"><option>SMS</option><option>Email</option><option>WhatsApp</option></select></label>
          <label>Category<select name="category"><option>EMI Reminder</option><option>Maturity Alert</option><option>Payment Confirmation</option><option>Loan Approval</option><option>Birthday Wish</option></select></label>
          <label>Recipient (Phone/Email)<input name="recipient" required /></label>
          <label>Message<input name="message" required /></label>
          <button className="btn">+ Send Notification</button>
          {err && <div className="err">{err}</div>}
        </form>
      )}
      <div className="panel">
        <table>
          <thead><tr><th>Date</th><th>Channel</th><th>Category</th><th>Recipient</th><th>Message</th><th>Status</th></tr></thead>
          <tbody>
            {!rows.length && <EmptyRow cols={6} msg="No notifications sent yet." />}
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{new Date(r.created_at).toLocaleString()}</td>
                <td>{r.channel}</td><td>{r.category}</td><td>{r.recipient}</td><td>{r.message}</td>
                <td><Chip s="active" /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function Audit() {
  const [rows] = useList('/audit-events');
  return (
    <>
      <h2>Audit Trail</h2>
      <div className="panel">
        <table>
          <thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Record</th><th>Detail</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{new Date(r.at).toLocaleString()}</td>
                <td>{r.actor || '—'}</td>
                <td>{r.action}</td>
                <td>{r.entity_type}</td>
                <td><code>{JSON.stringify(r.detail)}</code></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
