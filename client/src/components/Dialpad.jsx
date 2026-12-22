import React, { useState, useEffect } from 'react';
import { Phone, Delete, RotateCcw, X } from 'lucide-react';
import { playDtmfTone } from '../utils/dtmf';

const KEYPAD_BUTTONS = [
  { digit: '1', sub: '' },
  { digit: '2', sub: 'ABC' },
  { digit: '3', sub: 'DEF' },
  { digit: '4', sub: 'GHI' },
  { digit: '5', sub: 'JKL' },
  { digit: '6', sub: 'MNO' },
  { digit: '7', sub: 'PQRS' },
  { digit: '8', sub: 'TUV' },
  { digit: '9', sub: 'WXYZ' },
  { digit: '*', sub: '' },
  { digit: '0', sub: '+' },
  { digit: '#', sub: '' },
];

export function Dialpad({
  onMakeCall,
  activeCall,
  onSendDtmf,
  lastDialedNumber,
  onTriggerTestIncoming,
  isSimulatedMode = false,
}) {
  const [phoneNumber, setPhoneNumber] = useState('');

  // Handle keyboard typing for dialpad
  useEffect(() => {
    const handleKeyDown = (e) => {
      // If typing inside an input element, let the input's native onChange handle it
      if (e.target.tagName === 'INPUT') {
        if (e.key === 'Enter' && !activeCall && phoneNumber.trim()) {
          onMakeCall(phoneNumber.trim());
        }
        return;
      }

      const key = e.key;
      if (/^[0-9*#+]$/.test(key)) {
        playDtmfTone(key);
        if (activeCall && onSendDtmf) {
          onSendDtmf(key);
        } else {
          setPhoneNumber((prev) => prev + key);
        }
      } else if (key === 'Backspace') {
        if (!activeCall) {
          setPhoneNumber((prev) => prev.slice(0, -1));
        }
      } else if (key === 'Enter' && !activeCall && phoneNumber.trim()) {
        onMakeCall(phoneNumber.trim());
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeCall, onSendDtmf, onMakeCall, phoneNumber]);

  const handleDigitClick = (digit) => {
    playDtmfTone(digit);
    if (activeCall && onSendDtmf) {
      onSendDtmf(digit);
    } else {
      setPhoneNumber((prev) => prev + digit);
    }
  };

  const handleBackspace = () => {
    setPhoneNumber((prev) => prev.slice(0, -1));
  };

  const handleClear = () => {
    setPhoneNumber('');
  };

  const handleRedial = () => {
    if (lastDialedNumber) {
      setPhoneNumber(lastDialedNumber);
    }
  };

  const handleCall = () => {
    if (!phoneNumber.trim()) return;
    onMakeCall(phoneNumber.trim());
  };

  return (
    <div
      className="glass-panel"
      style={{
        width: '100%',
        maxWidth: '380px',
        padding: '28px 24px',
        display: 'flex',
        flexDirection: 'column',
        gap: '20px',
        margin: '0 auto',
      }}
    >
      {/* Display Screen */}
      <div
        style={{
          background: 'rgba(0, 0, 0, 0.45)',
          borderRadius: 'var(--radius-md)',
          padding: '16px 18px',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          display: 'flex',
          flexDirection: 'column',
          gap: '6px',
          minHeight: '88px',
          justifyContent: 'center',
          position: 'relative',
        }}
      >
        <span
          style={{
            fontSize: '0.72rem',
            color: 'var(--text-muted)',
            textTransform: 'uppercase',
            letterSpacing: '1px',
            fontWeight: 600,
          }}
        >
          {activeCall ? 'In-Call Keypad (DTMF)' : 'Dial Number or Client ID'}
        </span>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <input
            id="dialpad-input"
            type="text"
            value={phoneNumber}
            onChange={(e) => setPhoneNumber(e.target.value)}
            placeholder={activeCall ? 'Press digits...' : '+1 (555) 000-0000'}
            style={{
              background: 'transparent',
              color: '#fff',
              fontSize: phoneNumber.length > 12 ? '1.35rem' : '1.75rem',
              fontWeight: 700,
              fontFamily: "'JetBrains Mono', monospace",
              width: '100%',
              letterSpacing: '1px',
            }}
          />

          {phoneNumber && !activeCall && (
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                onClick={handleBackspace}
                title="Backspace"
                style={{
                  color: 'var(--text-secondary)',
                  padding: '4px',
                  display: 'flex',
                  alignItems: 'center',
                }}
              >
                <Delete size={20} />
              </button>
              <button
                onClick={handleClear}
                title="Clear"
                style={{
                  color: 'var(--text-muted)',
                  padding: '4px',
                  display: 'flex',
                  alignItems: 'center',
                }}
              >
                <X size={18} />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Tactile 12-Key Pad */}
      <div className="keypad-grid">
        {KEYPAD_BUTTONS.map(({ digit, sub }) => (
          <button
            key={digit}
            type="button"
            className="keypad-btn"
            onClick={() => handleDigitClick(digit)}
          >
            <span className="keypad-digit">{digit}</span>
            <span className="keypad-sub">{sub}</span>
          </button>
        ))}
      </div>

      {/* Call Action Bar */}
      {!activeCall ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          {lastDialedNumber && (
            <button
              onClick={handleRedial}
              title={`Redial ${lastDialedNumber}`}
              style={{
                width: '54px',
                height: '54px',
                borderRadius: '50%',
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-color)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--text-secondary)',
              }}
            >
              <RotateCcw size={20} />
            </button>
          )}

          <button
            onClick={handleCall}
            disabled={!phoneNumber.trim()}
            className="call-btn-dial"
            style={{ flex: 1 }}
          >
            <Phone size={22} fill="currentColor" />
            <span>Call</span>
          </button>
        </div>
      ) : (
        <div style={{ textAlign: 'center', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
          Press keys above to transmit live DTMF touch-tones during the call
        </div>
      )}
    </div>
  );
}
