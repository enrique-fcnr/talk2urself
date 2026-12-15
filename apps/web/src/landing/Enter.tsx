import { useState, type FormEvent } from 'react';
import { turned } from './portrait';
import logo from '../brand/logo-light.png';
import { contact } from './contact';

// What the app's address shows to a browser without access: the code goes to the server, which answers with a cookie.
export default function Enter() {
  const [code, setCode] = useState(''), [checking, setChecking] = useState(false), [error, setError] = useState('');
  async function enter(event: FormEvent) {
    event.preventDefault();
    if (!code.trim() || checking) return;
    setChecking(true); setError('');
    try {
      const response = await fetch('/api/access', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) });
      if (response.ok) { location.replace(location.pathname.endsWith('/memories') ? '/memories' : '/app'); return; }
      setError(((await response.json().catch(() => null)) as { error?: string } | null)?.error ?? 'Could not check the code. Try again.');
    } catch { setError('Could not reach the server. Check your connection and try again.'); }
    setChecking(false);
  }
  return <main className="enter">
    <a className="logo" href="/" aria-label="Talk2urself, back to the front page"><img src={logo} alt="" /></a>
    <img className="enter-portrait" src={turned} alt="" />
    <div className="enter-panel">
      <p className="label">Private demo</p>
      <h1>Enter your<br />access code</h1>
      <p className="note">The app is by invitation for now. This browser will remember you.</p>
      <form onSubmit={(event) => void enter(event)}>
        <label htmlFor="code">Access code</label>
        <div className="enter-field">
          <input id="code" name="code" type="password" autoComplete="current-password" autoCapitalize="none" spellCheck={false} autoFocus maxLength={200} value={code} onChange={(event) => setCode(event.target.value)} aria-describedby="code-error" aria-invalid={!!error} />
          <button className="pill" disabled={checking || !code.trim()}>{checking ? 'Checking…' : 'Open app'}</button>
        </div>
        <p className="enter-error" id="code-error" role="alert">{error}</p>
      </form>
      <p className="note">No code? <a href={contact} target="_blank" rel="noreferrer">Request access</a></p>
    </div>
  </main>;
}
