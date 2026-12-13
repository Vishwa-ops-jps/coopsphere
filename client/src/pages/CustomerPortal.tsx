import { FormEvent, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { api, Chip, EmptyRow, inr, Row } from '../api';
import { compressImageFile, openPrintableDocument } from '../utils/printDoc';

type PortalData = {
  profile: Row;
  accounts: Row[];
  transactions: Row[];
  loans: Row[];
  payments?: Row[];
};

type TabKey = 'overview' | 'upi' | 'loan' | 'transfer' | 'fdrd' | 'security';

export function CustomerPortal() {
  const [data, setData] = useState<PortalData | null>(null);
  const [tab, setTab] = useState<TabKey>('overview');
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [stmt, setStmt] = useState<Row[] | null>(null);
  const [stmtAcct, setStmtAcct] = useState<Row | null>(null);
  const [sch, setSch] = useState<Row[]>([]);
  const [schLoan, setSchLoan] = useState<Row | null>(null);

  // UPI QR state
  const [upiPurpose, setUpiPurpose] = useState<'emi' | 'deposit'>('emi');
  const [upiLoanId, setUpiLoanId] = useState('');
  const [upiAcctId, setUpiAcctId] = useState('');
  const [upiAmount, setUpiAmount] = useState('500');
  const [upiRef, setUpiRef] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');

  // Loan Eligibility + Application state
  const [income, setIncome] = useState('40000');
  const [existingEmi, setExistingEmi] = useState('0');
  const [loanProduct, setLoanProduct] = useState('personal');
  const [loanPrincipal, setLoanPrincipal] = useState('50000');
  const [loanRate, setLoanRate] = useState('10.5');
  const [loanMonths, setLoanMonths] = useState('24');

  // Transfer state
  const [fromAcctId, setFromAcctId] = useState('');
  const [toAcctNo, setToAcctNo] = useState('');
  const [txAmount, setTxAmount] = useState('');
  const [txNote, setTxNote] = useState('');

  // FD/RD Calculator & Request state
  const [fdType, setFdType] = useState<'fd' | 'rd'>('fd');
  const [fdAmount, setFdAmount] = useState('25000');
  const [fdMonths, setFdMonths] = useState('12');

  // KYC & Password state
  const [photoUrl, setPhotoUrl] = useState('');
  const [docUrl, setDocUrl] = useState('');
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');

  const load = () =>
    api('/portal/me')
      .then((d: PortalData) => {
        setData(d);
        if (!fromAcctId && d.accounts?.[0]?.id) setFromAcctId(d.accounts[0].id);
        if (!upiAcctId && d.accounts?.[0]?.id) setUpiAcctId(d.accounts[0].id);
        if (!upiLoanId && d.loans?.[0]?.id) setUpiLoanId(d.loans[0].id);
      })
      .catch((x: any) => setErr(x.message));

  useEffect(() => {
    load();
  }, []);

  const upiUri =
    `upi://pay?pa=${encodeURIComponent('shrichidambaram@sbi')}` +
    `&pn=${encodeURIComponent('Shri Chidambara Bank')}` +
    (Number(upiAmount) > 0 ? `&am=${encodeURIComponent(String(Number(upiAmount).toFixed(2)))}` : '') +
    `&cu=INR&tn=${encodeURIComponent(
      `${upiPurpose.toUpperCase()} - ${data?.profile?.member_number || 'Member'}`
    )}`;

  useEffect(() => {
    QRCode.toDataURL(upiUri, { width: 210, margin: 2 })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''));
  }, [upiUri]);

  if (err && !data) return <div className="err" role="alert">{err}</div>;
  if (!data) return <p>Loading your banking profile...</p>;

  const { profile, accounts, transactions, loans, payments = [] } = data;
  const totalBalance = accounts.reduce((sum, a) => sum + Number(a.balance || 0), 0);

  // Eligibility math
  const maxEmi = Math.max(0, Math.round(Number(income || 0) * 0.5 - Number(existingEmi || 0)));
  const rMon = Number(loanRate || 10.5) / 1200;
  const nMon = Math.max(1, Number(loanMonths || 24));
  const maxPrincipal =
    rMon > 0 ? Math.round((maxEmi * ((1 + rMon) ** nMon - 1)) / (rMon * (1 + rMon) ** nMon)) : maxEmi * nMon;

  // FD/RD maturity estimate
  const fdRate = fdType === 'fd' ? 7.25 : 6.75;
  const pNum = Number(fdAmount || 0);
  const mNum = Math.max(3, Number(fdMonths || 12));
  const fdMaturity =
    fdType === 'fd'
      ? Math.round(pNum * (1 + (fdRate / 100) * (mNum / 12)))
      : Math.round(pNum * mNum + (pNum * mNum * (mNum + 1) * fdRate) / 2400);

  const switchTab = (next: TabKey) => {
    setTab(next);
    setErr('');
    setMsg('');
  };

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
          Transactions
          <b>{transactions.length}</b>
        </div>
      </div>

      <div className="panel">
        <div className="quick-grid">
          <button className={`btn sm ${tab === 'overview' ? '' : 'alt'}`} onClick={() => switchTab('overview')}>
            Overview &amp; Passbook
          </button>
          <button className={`btn sm ${tab === 'upi' ? '' : 'alt'}`} onClick={() => switchTab('upi')}>
            Pay EMI / UPI
          </button>
          <button className={`btn sm ${tab === 'transfer' ? '' : 'alt'}`} onClick={() => switchTab('transfer')}>
            Fund Transfer
          </button>
          <button className={`btn sm ${tab === 'loan' ? '' : 'alt'}`} onClick={() => switchTab('loan')}>
            Apply for Loan
          </button>
          <button className={`btn sm ${tab === 'fdrd' ? '' : 'alt'}`} onClick={() => switchTab('fdrd')}>
            FD / RD Calculator
          </button>
          <button className={`btn sm ${tab === 'security' ? '' : 'alt'}`} onClick={() => switchTab('security')}>
            KYC &amp; Password
          </button>
        </div>
      </div>

      {err && <div className="err" role="alert">{err}</div>}
      {msg && <div className="panel" style={{ borderColor: '#0F766E', color: '#0F766E', fontWeight: 600 }}>{msg}</div>}

      {tab === 'upi' && (
        <div className="panel">
          <h3>Pay EMI / Deposit via UPI QR</h3>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'center' }}>
            <form
              style={{ flex: '1 1 250px', display: 'flex', flexDirection: 'column', gap: 10 }}
              onSubmit={async (e: FormEvent) => {
                e.preventDefault();
                setErr('');
                setMsg('');
                try {
                  const r = await api('/portal/pay-upi', 'POST', {
                    purpose: upiPurpose,
                    loan_id: upiPurpose === 'emi' ? upiLoanId || undefined : undefined,
                    account_id: upiPurpose === 'deposit' ? upiAcctId || undefined : undefined,
                    amount: Number(upiAmount),
                    reference_no: upiRef,
                  });
                  setMsg(`UPI payment submitted (Ref: ${r.reference_no}) for bank verification.`);
                  setUpiRef('');
                  load();
                } catch (x: any) {
                  setErr(x.message);
                }
              }}
            >
              <label>
                Purpose
                <select value={upiPurpose} onChange={(e) => setUpiPurpose(e.target.value as 'emi' | 'deposit')}>
                  <option value="emi">Loan EMI Payment</option>
                  <option value="deposit">Account / Pigmy Deposit</option>
                </select>
              </label>
              {upiPurpose === 'emi' && loans.length > 0 && (
                <label>
                  Select Loan
                  <select value={upiLoanId} onChange={(e) => setUpiLoanId(e.target.value)}>
                    {loans.map((l) => (
                      <option key={l.id} value={l.id}>{String(l.product).toUpperCase()} · EMI {inr(l.emi)}</option>
                    ))}
                  </select>
                </label>
              )}
              {upiPurpose === 'deposit' && accounts.length > 0 && (
                <label>
                  Select Account
                  <select value={upiAcctId} onChange={(e) => setUpiAcctId(e.target.value)}>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>{a.account_number} · {String(a.type).toUpperCase()}</option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                Amount (₹)
                <input type="number" min="1" step="0.01" value={upiAmount} onChange={(e) => setUpiAmount(e.target.value)} required />
              </label>
              <label>
                UPI UTR / Reference No. (after paying)
                <input value={upiRef} onChange={(e) => setUpiRef(e.target.value)} placeholder="Optional 12-digit UTR" />
              </label>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <a className="btn sm alt" href={upiUri} style={{ textDecoration: 'none' }}>Open UPI App</a>
                <button className="btn sm">Submit Payment Proof</button>
              </div>
            </form>
            {qrDataUrl && (
              <div style={{ textAlign: 'center', padding: 12, border: '1.5px solid #082F68', borderRadius: 12, background: '#fff' }}>
                <img src={qrDataUrl} alt="UPI QR" style={{ width: 180, height: 180, display: 'block' }} />
                <div style={{ fontSize: 12, fontWeight: 700, color: '#082F68', marginTop: 6 }}>
                  Scan &amp; Pay ₹{Number(upiAmount || 0).toFixed(2)}
                </div>
                <div className="muted" style={{ margin: 0, fontSize: 11 }}>shrichidambaram@sbi</div>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'transfer' && (
        <form
          className="panel row"
          onSubmit={async (e: FormEvent) => {
            e.preventDefault();
            setErr('');
            setMsg('');
            try {
              await api('/portal/transfer', 'POST', {
                from_account_id: fromAcctId,
                to_account_number: toAcctNo,
                amount: Number(txAmount),
                note: txNote,
              });
              setMsg(`Transferred ₹${Number(txAmount).toLocaleString('en-IN')} to ${toAcctNo}.`);
              setToAcctNo('');
              setTxAmount('');
              setTxNote('');
              load();
            } catch (x: any) {
              setErr(x.message);
            }
          }}
        >
          <h3 style={{ width: '100%' }}>Account-to-Account Fund Transfer</h3>
          <label>
            From Account
            <select value={fromAcctId} onChange={(e) => setFromAcctId(e.target.value)} required>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>{a.account_number} · {inr(a.balance)}</option>
              ))}
            </select>
          </label>
          <label>
            To Account Number
            <input value={toAcctNo} onChange={(e) => setToAcctNo(e.target.value)} placeholder="e.g. A100002" required />
          </label>
          <label>
            Amount (₹)
            <input type="number" min="1" step="0.01" value={txAmount} onChange={(e) => setTxAmount(e.target.value)} required />
          </label>
          <label>
            Remarks
            <input value={txNote} onChange={(e) => setTxNote(e.target.value)} placeholder="Optional note" />
          </label>
          <button className="btn">Send Money</button>
        </form>
      )}

      {tab === 'loan' && (
        <div className="grid-2">
          <div className="panel">
            <h3>Loan Eligibility Calculator</h3>
            <div className="row" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <label>
                Monthly Income (₹)
                <input type="number" value={income} onChange={(e) => setIncome(e.target.value)} />
              </label>
              <label>
                Existing Monthly EMIs (₹)
                <input type="number" value={existingEmi} onChange={(e) => setExistingEmi(e.target.value)} />
              </label>
            </div>
            <p style={{ marginTop: 12 }}>
              Eligible Max EMI: <b>₹{maxEmi.toLocaleString('en-IN')}</b>
              <br />
              Estimated Max Loan: <b>₹{maxPrincipal.toLocaleString('en-IN')}</b> (for {nMon} mo @ {loanRate}%)
            </p>
          </div>
          <form
            className="panel"
            style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
            onSubmit={async (e: FormEvent) => {
              e.preventDefault();
              setErr('');
              setMsg('');
              try {
                await api('/portal/loans', 'POST', {
                  product: loanProduct,
                  principal: Number(loanPrincipal),
                  rate: Number(loanRate),
                  months: Number(loanMonths),
                });
                setMsg('Loan application submitted to branch manager for sanction.');
                load();
              } catch (x: any) {
                setErr(x.message);
              }
            }}
          >
            <h3>Apply for a Loan</h3>
            <label>
              Loan Product
              <select value={loanProduct} onChange={(e) => setLoanProduct(e.target.value)}>
                {['personal', 'gold', 'business', 'agricultural', 'vehicle', 'mortgage'].map((p) => (
                  <option key={p} value={p}>{p.toUpperCase()}</option>
                ))}
              </select>
            </label>
            <label>
              Amount Needed (₹)
              <input type="number" min="1000" value={loanPrincipal} onChange={(e) => setLoanPrincipal(e.target.value)} required />
            </label>
            <label>
              Interest Rate (% p.a.)
              <input type="number" step="0.1" value={loanRate} onChange={(e) => setLoanRate(e.target.value)} required />
            </label>
            <label>
              Tenure (Months)
              <input type="number" min="3" max="360" value={loanMonths} onChange={(e) => setLoanMonths(e.target.value)} required />
            </label>
            <button className="btn">Submit Loan Application</button>
          </form>
        </div>
      )}

      {tab === 'fdrd' && (
        <form
          className="panel row"
          onSubmit={async (e: FormEvent) => {
            e.preventDefault();
            setErr('');
            setMsg('');
            try {
              const res = await api('/portal/fd-rd', 'POST', {
                type: fdType,
                tenure_months: Number(fdMonths),
              });
              setMsg(`Opened ${fdType.toUpperCase()} account ${res.account_number} (Maturity: ${res.maturity_date?.slice(0, 10)}).`);
              load();
            } catch (x: any) {
              setErr(x.message);
            }
          }}
        >
          <h3 style={{ width: '100%' }}>FD / RD Maturity Calculator &amp; Account Request</h3>
          <label>
            Deposit Type
            <select value={fdType} onChange={(e) => setFdType(e.target.value as 'fd' | 'rd')}>
              <option value="fd">Fixed Deposit (FD @ 7.25%)</option>
              <option value="rd">Recurring Deposit (RD @ 6.75%)</option>
            </select>
          </label>
          <label>
            {fdType === 'fd' ? 'Deposit Amount (₹)' : 'Monthly Installment (₹)'}
            <input type="number" min="500" value={fdAmount} onChange={(e) => setFdAmount(e.target.value)} />
          </label>
          <label>
            Tenure (Months)
            <input type="number" min="3" max="120" value={fdMonths} onChange={(e) => setFdMonths(e.target.value)} />
          </label>
          <div style={{ width: '100%', fontSize: 14 }}>
            Estimated Maturity Value: <b>₹{fdMaturity.toLocaleString('en-IN')}</b> ({fdRate}% p.a. for {mNum} months)
          </div>
          <button className="btn alt">Open {fdType.toUpperCase()} Account</button>
        </form>
      )}

      {tab === 'security' && (
        <div className="grid-2">
          <form
            className="panel"
            style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
            onSubmit={async (e: FormEvent) => {
              e.preventDefault();
              setErr('');
              setMsg('');
              try {
                await api('/portal/kyc-upload', 'POST', {
                  ...(photoUrl ? { kyc_photo_url: photoUrl } : {}),
                  ...(docUrl ? { kyc_doc_url: docUrl } : {}),
                });
                setMsg('KYC photo/documents uploaded for verification.');
                setPhotoUrl('');
                setDocUrl('');
                load();
              } catch (x: any) {
                setErr(x.message);
              }
            }}
          >
            <h3>Upload KYC Photo &amp; ID (Camera)</h3>
            <label>
              Your Photo (Camera)
              <input
                type="file"
                accept="image/*"
                capture="user"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (file) setPhotoUrl(await compressImageFile(file));
                }}
              />
            </label>
            <label>
              Aadhaar / PAN Photo (Camera)
              <input
                type="file"
                accept="image/*"
                capture="environment"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (file) setDocUrl(await compressImageFile(file));
                }}
              />
            </label>
            <button className="btn">Upload KYC Documents</button>
          </form>

          <form
            className="panel"
            style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
            onSubmit={async (e: FormEvent) => {
              e.preventDefault();
              setErr('');
              setMsg('');
              try {
                await api('/portal/change-password', 'POST', {
                  current_password: curPw,
                  new_password: newPw,
                });
                setMsg('Password updated successfully.');
                setCurPw('');
                setNewPw('');
              } catch (x: any) {
                setErr(x.message);
              }
            }}
          >
            <h3>Change Login Password</h3>
            <label>
              Current Password
              <input type="password" value={curPw} onChange={(e) => setCurPw(e.target.value)} required />
            </label>
            <label>
              New Password (min 6 chars)
              <input type="password" minLength={6} value={newPw} onChange={(e) => setNewPw(e.target.value)} required />
            </label>
            <button className="btn alt">Update Password</button>
          </form>
        </div>
      )}

      {tab === 'overview' && (
        <>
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

          {payments.length > 0 && (
            <div className="panel">
              <h3>My UPI Payment Submissions</h3>
              <table>
                <thead><tr><th>Ref</th><th>Purpose</th><th className="num">Amount</th><th>Status</th><th>Date</th></tr></thead>
                <tbody>
                  {payments.map((p) => (
                    <tr key={p.id}>
                      <td>{p.reference_no}</td>
                      <td>{String(p.purpose).toUpperCase()}</td>
                      <td className="num">{inr(p.amount)}</td>
                      <td><Chip s={p.status === 'completed' ? 'active' : 'pending'} /></td>
                      <td>{new Date(p.created_at).toLocaleString()}</td>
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
      )}
    </>
  );
}
