import { FormEvent, useState } from 'react';
import { api, inr, useList } from '../api';
import { openPrintableDocument } from '../utils/printDoc';

type PigmyAccount = {
  id: string;
  account_number: string;
  type: string;
  balance: number;
  member_name: string;
  member_phone?: string;
  member_number: string;
  collected_today: number;
};

type Receipt = {
  id: string;
  account_number: string;
  member_name: string;
  member_phone?: string;
  amount: number;
  new_balance: number;
  description: string;
  created_at: string;
};

export function PigmyPage({ role }: { role: string }) {
  const [accounts, load] = useList('/pigmy/accounts');
  const [selectedId, setSelectedId] = useState('');
  const [amount, setAmount] = useState('100');
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [lastReceipt, setLastReceipt] = useState<Receipt | null>(null);

  const canCollect = ['cashier', 'officer', 'manager', 'admin'].includes(role);
  const totalToday = (accounts as PigmyAccount[]).reduce(
    (sum, a) => sum + Number(a.collected_today || 0),
    0
  );

  const collect = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedId || busy) return;
    setBusy(true);
    setErr('');
    try {
      const res = await api('/pigmy/collect', 'POST', {
        account_id: selectedId,
        amount: Number(amount),
        note,
      });
      setLastReceipt(res);
      setNote('');
      load();
    } catch (x: any) {
      setErr(x.message);
    } finally {
      setBusy(false);
    }
  };

  const printReceipt = (r: Receipt) => {
    openPrintableDocument({
      title: 'Pigmy / RD Collection Receipt',
      subtitle: `Receipt ID: ${r.id}`,
      summaryPairs: [
        ['Member', r.member_name],
        ['Account No.', r.account_number],
        ['Amount Collected', inr(r.amount)],
        ['Updated Balance', inr(r.new_balance)],
        ['Date & Time', new Date(r.created_at).toLocaleString()],
        ['Remarks', r.description || 'Daily collection'],
      ],
      footerNote: 'Thank you for banking with Shri Chidambara Bank.',
    });
  };

  const whatsappUrl = (r: Receipt) => {
    const msg =
      `Shri Chidambara Bank Receipt\n` +
      `Member: ${r.member_name}\n` +
      `Account: ${r.account_number}\n` +
      `Collected: ${inr(r.amount)}\n` +
      `New Balance: ${inr(r.new_balance)}\n` +
      `Date: ${new Date(r.created_at).toLocaleString()}`;
    const phone = (r.member_phone || '').replace(/\D/g, '');
    return phone
      ? `https://wa.me/${phone.length === 10 ? '91' + phone : phone}?text=${encodeURIComponent(msg)}`
      : `https://wa.me/?text=${encodeURIComponent(msg)}`;
  };

  return (
    <>
      <h2>Pigmy & Daily Collection Agent</h2>

      <div className="cards">
        <div className="card">
          Today&apos;s Collection
          <b>{inr(totalToday)}</b>
        </div>
        <div className="card">
          Active Pigmy / RD Accounts
          <b>{accounts.length}</b>
        </div>
      </div>

      {canCollect && (
        <form className="panel row" onSubmit={collect}>
          <label>
            Pigmy / RD Account
            <select
              value={selectedId}
              onChange={(e) => setSelectedId(e.target.value)}
              required
            >
              <option value="">Select account...</option>
              {(accounts as PigmyAccount[]).map((a) => (
                <option key={a.id} value={a.id}>
                  {a.account_number} · {a.member_name} ({a.type.toUpperCase()})
                </option>
              ))}
            </select>
          </label>
          <label>
            Amount (₹)
            <input
              type="number"
              min="1"
              step="1"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
            />
          </label>
          <label>
            Note (Optional)
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Daily shop collection"
            />
          </label>
          <button className="btn alt" disabled={busy}>
            {busy ? 'Posting...' : '+ Collect & Post'}
          </button>
          {err && <div className="err" role="alert">{err}</div>}
        </form>
      )}

      {lastReceipt && (
        <div className="panel">
          <div className="top-row">
            <h3>Collection Posted: {inr(lastReceipt.amount)}</h3>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn sm" onClick={() => printReceipt(lastReceipt)}>
                PDF / Print Receipt
              </button>
              <a
                className="btn sm alt"
                href={whatsappUrl(lastReceipt)}
                target="_blank"
                rel="noreferrer"
                style={{ textDecoration: 'none' }}
              >
                WhatsApp Receipt
              </a>
              <button className="btn sm no" onClick={() => setLastReceipt(null)}>
                Dismiss
              </button>
            </div>
          </div>
          <div className="muted" style={{ marginBottom: 0 }}>
            {lastReceipt.member_name} ({lastReceipt.account_number}) · New Balance:{' '}
            <b>{inr(lastReceipt.new_balance)}</b>
          </div>
        </div>
      )}

      <div className="panel">
        <h3>Pigmy & RD Accounts</h3>
        <table>
          <thead>
            <tr>
              <th>Account</th>
              <th>Member</th>
              <th>Type</th>
              <th>Phone</th>
              <th className="num">Collected Today</th>
              <th className="num">Balance</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {!accounts.length && (
              <tr>
                <td colSpan={7} className="muted" style={{ textAlign: 'center', padding: 20 }}>
                  No active Pigmy or RD accounts yet — open a Pigmy or RD account in Accounts.
                </td>
              </tr>
            )}
            {(accounts as PigmyAccount[]).map((a) => (
              <tr key={a.id}>
                <td>{a.account_number}</td>
                <td>{a.member_name}</td>
                <td>{a.type.toUpperCase()}</td>
                <td>{a.member_phone || '—'}</td>
                <td className="num">{inr(a.collected_today)}</td>
                <td className="num">{inr(a.balance)}</td>
                <td>
                  {canCollect && (
                    <button
                      type="button"
                      className="btn sm"
                      onClick={() => setSelectedId(a.id)}
                    >
                      Select
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
