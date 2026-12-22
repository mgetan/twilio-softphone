import React from 'react';
import { Phone, PhoneOff, PhoneIncoming, User } from 'lucide-react';

export function IncomingCallModal({ incomingCall, onAccept, onReject }) {
  if (!incomingCall) return null;

  const callerId = incomingCall.parameters?.From || 'Incoming Call';

  return (
    <div className="incoming-overlay">
      <div className="incoming-card">
        {/* Pulsing Avatar */}
        <div className="pulsing-avatar">
          <PhoneIncoming size={38} color="#fff" />
        </div>

        <p
          style={{
            color: 'var(--text-muted)',
            fontSize: '0.85rem',
            textTransform: 'uppercase',
            letterSpacing: '1px',
            fontWeight: 700,
            marginBottom: '4px',
          }}
        >
          Incoming Twilio Call
        </p>

        <h2
          style={{
            fontSize: '1.65rem',
            fontWeight: 800,
            color: '#fff',
            fontFamily: "'JetBrains Mono', monospace",
            marginBottom: '8px',
          }}
        >
          {callerId}
        </h2>

        <p
          style={{
            fontSize: '0.85rem',
            color: 'var(--text-secondary)',
            marginBottom: '32px',
          }}
        >
          Ringing on this web softphone...
        </p>

        {/* Action Buttons */}
        <div style={{ display: 'flex', gap: '16px', justifyContent: 'center' }}>
          {/* Reject */}
          <button
            onClick={onReject}
            style={{
              flex: 1,
              padding: '14px 20px',
              borderRadius: 'var(--radius-full)',
              background: 'linear-gradient(135deg, #ef4444, #dc2626)',
              color: '#fff',
              fontSize: '0.95rem',
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              boxShadow: '0 8px 20px -4px rgba(239, 68, 68, 0.5)',
            }}
          >
            <PhoneOff size={18} />
            <span>Decline</span>
          </button>

          {/* Accept */}
          <button
            onClick={onAccept}
            style={{
              flex: 1,
              padding: '14px 20px',
              borderRadius: 'var(--radius-full)',
              background: 'linear-gradient(135deg, #10b981, #059669)',
              color: '#fff',
              fontSize: '0.95rem',
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              boxShadow: '0 8px 20px -4px rgba(16, 185, 129, 0.5)',
            }}
          >
            <Phone size={18} fill="currentColor" />
            <span>Accept</span>
          </button>
        </div>
      </div>
    </div>
  );
}
