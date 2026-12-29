import React from 'react'
import { KeyRound, LogOut, Mail, Monitor, Moon, Sun } from 'lucide-react'

const themes = [['system', 'System', Monitor], ['light', 'Light', Sun], ['dark', 'Dark', Moon]]

export function SettingsWorkspace({ email, theme, onThemeChange, onKeys, onSignOut, busy }) {
  return <div className="account-settings">
    <section className="panel account-card" aria-labelledby="profile-info-heading">
      <div className="account-card-heading"><span className="ai-balance-icon"><Mail size={20} aria-hidden="true" /></span>
        <div><h2 id="profile-info-heading">Profile information</h2><p>View the email used for your Dockbench account.</p></div>
      </div>
      <dl className="account-fields"><div><dt>Email address</dt><dd>{email}</dd></div></dl>
    </section>
    <section className="panel account-card" aria-labelledby="appearance-heading">
      <div className="account-card-heading"><span className="ai-balance-icon"><Monitor size={20} aria-hidden="true" /></span>
        <div><h2 id="appearance-heading">Appearance</h2><p>Choose the theme for this browser.</p></div>
      </div>
      <div className="account-theme-options" role="group" aria-label="Color theme">
        {themes.map(([value, label, Icon]) => <button key={value} type="button" aria-pressed={theme === value} onClick={() => onThemeChange(value)}>
          <Icon size={17} aria-hidden="true" />{label}
        </button>)}
      </div>
    </section>
    <section className="panel account-card" aria-labelledby="access-heading">
      <div className="account-card-heading"><span className="ai-balance-icon"><KeyRound size={20} aria-hidden="true" /></span>
        <div><h2 id="access-heading">Account access</h2><p>Manage API access or end this browser session.</p></div>
      </div>
      <div className="account-actions">
        <button type="button" onClick={onKeys}><KeyRound size={16} aria-hidden="true" />Manage API keys</button>
        <button type="button" disabled={!!busy} onClick={onSignOut}><LogOut size={16} aria-hidden="true" />Sign out</button>
      </div>
    </section>
  </div>
}
