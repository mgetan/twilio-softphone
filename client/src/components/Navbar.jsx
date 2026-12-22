import React from 'react';
import {
  PhoneCall,
  Volume2,
  LogOut,
} from 'lucide-react';

export function Navbar({
  identity,
  onIdentityChange,
  deviceStatus,
  isSimulatedMode,
  onToggleSimulatedMode,
  onOpenAudioSettings,
  onOpenSetupGuide,
  activeTab,
  onTabChange,
  voicemailCount = 0,
  onLock,
  hasPasscode = false,
}) {
  const getStatusBadge = () => {
    switch (deviceStatus) {
      case 'ready':
        return {
          label: isSimulatedMode ? 'Simulator Ready' : 'Twilio Ready',
          color: 'var(--status-ready)',
          bg: 'var(--status-ready-bg)',
          pulse: true,
        };
      case 'in-call':
        return {
          label: 'In Call',
          color: 'var(--status-incall)',
          bg: 'var(--status-incall-bg)',
          pulse: true,
        };
      case 'registering':
        return {
          label: 'Registering...',
          color: 'var(--status-warning)',
          bg: 'var(--status-warning-bg)',
          pulse: false,
        };
      case 'locked':
        return {
          label: 'Locked',
          color: '#f59e0b',
          bg: 'rgba(245, 158, 11, 0.15)',
          pulse: false,
        };
      case 'error':
        if (activeTab === 'setup') {
          return {
            label: 'Setup Required',
            color: '#f59e0b',
            bg: 'rgba(245, 158, 11, 0.15)',
            pulse: false,
          };
        }
        return {
          label: 'Connection Error',
          color: 'var(--status-error)',
          bg: 'var(--status-error-bg)',
          pulse: false,
        };
      case 'offline':
      default:
        return {
          label: 'Offline',
          color: 'var(--text-muted)',
          bg: 'rgba(255,255,255,0.05)',
          pulse: false,
        };
    }
  };

  const status = getStatusBadge();

  return (
    <header className="app-header">
      {/* Brand & Status */}
      <div className="header-brand">
        <div
          className="brand-logo-text"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            textDecoration: 'none',
            minWidth: 0,
          }}
        >
          <div
            style={{
              width: '40px',
              height: '40px',
              borderRadius: '12px',
              background: 'linear-gradient(135deg, #ef4444, #f43f5e)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 8px 20px -4px rgba(239, 68, 68, 0.5)',
              flexShrink: 0,
            }}
          >
            <PhoneCall size={22} color="#fff" />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontWeight: 800, fontSize: '1.15rem', letterSpacing: '-0.3px', whiteSpace: 'nowrap' }}>
                Twilio <span style={{ color: '#f43f5e' }}>Voice</span>
              </span>
              <span
                style={{
                  fontSize: '0.68rem',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '1px',
                  padding: '2px 6px',
                  borderRadius: '4px',
                  background: 'rgba(244, 63, 94, 0.15)',
                  color: '#f43f5e',
                  flexShrink: 0,
                }}
              >
                PRO
              </span>
            </div>
            <p className="brand-subtitle" style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
              Business Phone & Voicemail
            </p>
          </div>
        </div>

        {/* Status Pill */}
        <div
          className="status-pill"
          style={{ background: status.bg, color: status.color, border: `1px solid ${status.color}33`, flexShrink: 0 }}
        >
          <div
            className={`status-dot ${status.pulse ? 'pulse' : ''}`}
            style={{ background: status.color }}
          />
          {status.label}
        </div>
      </div>

      {/* Center Nav Tabs */}
      <nav className="header-nav">
        {[
          { id: 'dialer', label: 'Dialer' },
          { id: 'recent', label: 'Call Log' },
          { id: 'voicemails', label: 'Voicemails', count: voicemailCount },
          { id: 'contacts', label: 'Contacts' },
          { id: 'setup', label: 'Settings' },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => onTabChange(tab.id)}
            style={{
              padding: '6px 16px',
              borderRadius: 'var(--radius-full)',
              fontSize: '0.85rem',
              fontWeight: 600,
              color: activeTab === tab.id ? '#fff' : 'var(--text-secondary)',
              background: activeTab === tab.id ? 'rgba(255, 255, 255, 0.12)' : 'transparent',
              boxShadow: activeTab === tab.id ? '0 2px 8px rgba(0,0,0,0.3)' : 'none',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              whiteSpace: 'nowrap',
            }}
          >
            <span>{tab.label}</span>
            {Boolean(tab.count && tab.count > 0) && (
              <span
                style={{
                  background: activeTab === tab.id ? '#f43f5e' : 'rgba(244, 63, 94, 0.25)',
                  color: '#fff',
                  fontSize: '0.68rem',
                  fontWeight: 700,
                  padding: '1px 6px',
                  borderRadius: '10px',
                  lineHeight: '1.2',
                }}
              >
                {tab.count}
              </span>
            )}
          </button>
        ))}
      </nav>

      {/* Right Action Tools */}
      <div className="header-actions">
        {/* Logout Button */}
        {onLock && (
          <button
            onClick={onLock}
            title="Logout (clears session and requires passcode)"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '7px 12px',
              borderRadius: 'var(--radius-full)',
              fontSize: '0.8rem',
              fontWeight: 600,
              background: 'rgba(239, 68, 68, 0.12)',
              color: '#f87171',
              border: '1px solid rgba(239, 68, 68, 0.25)',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            <LogOut size={14} />
            <span>Logout</span>
          </button>
        )}

        {/* Audio Devices Modal Trigger */}
        <button
          onClick={onOpenAudioSettings}
          title="Audio Devices & Microphone Test"
          style={{
            width: '36px',
            height: '36px',
            borderRadius: '50%',
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-color)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'var(--text-secondary)',
            flexShrink: 0,
          }}
        >
          <Volume2 size={18} />
        </button>
      </div>
    </header>
  );
}
