import React, { useState, useEffect } from 'react';
import {
  PhoneOff,
  Mic,
  MicOff,
  Pause,
  Play,
  Grid,
  Volume2,
  Radio,
  User,
} from 'lucide-react';
import { MicAudioMeter } from '../utils/audioMeter';

export function ActiveCallCard({
  callStatus,
  callDuration,
  isMuted,
  isOnHold,
  activeCallInfo,
  onHangup,
  onToggleMute,
  onToggleHold,
  showKeypad,
  onToggleKeypad,
  audioDeviceId,
}) {
  const [micLevel, setMicLevel] = useState(0);

  // Monitor microphone volume during active call
  useEffect(() => {
    if (callStatus === 'open' && !isMuted) {
      const meter = new MicAudioMeter((level) => {
        setMicLevel(level);
      });
      meter.start(audioDeviceId);

      return () => {
        meter.stop();
      };
    } else {
      setMicLevel(0);
    }
  }, [callStatus, isMuted, audioDeviceId]);

  // Format seconds to mm:ss or hh:mm:ss
  const formatDuration = (totalSec) => {
    const hours = Math.floor(totalSec / 3600);
    const minutes = Math.floor((totalSec % 3600) / 60);
    const seconds = totalSec % 60;

    const pad = (n) => String(n).padStart(2, '0');
    if (hours > 0) {
      return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
    }
    return `${pad(minutes)}:${pad(seconds)}`;
  };

  const getStatusText = () => {
    if (isOnHold) return 'Call On Hold';
    if (isMuted) return 'Muted';
    if (callStatus === 'ringing') return 'Ringing...';
    if (callStatus === 'connecting') return 'Connecting...';
    if (callStatus === 'open') return 'Call in Progress';
    return 'Active Call';
  };

  const targetName = activeCallInfo?.direction === 'inbound'
    ? activeCallInfo?.from || 'Unknown Caller'
    : activeCallInfo?.to || 'Remote Party';

  return (
    <div
      className="glass-panel"
      style={{
        width: '100%',
        maxWidth: '380px',
        padding: '32px 24px',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '24px',
        margin: '0 auto',
        position: 'relative',
        overflow: 'hidden',
      }}
    >
      {/* Background glowing aura */}
      <div
        style={{
          position: 'absolute',
          top: '-40px',
          width: '200px',
          height: '200px',
          borderRadius: '50%',
          background: callStatus === 'open'
            ? 'radial-gradient(circle, rgba(16, 185, 129, 0.2) 0%, transparent 70%)'
            : 'radial-gradient(circle, rgba(59, 130, 246, 0.2) 0%, transparent 70%)',
          pointerEvents: 'none',
        }}
      />

      {/* Avatar with Pulse Animation */}
      <div style={{ position: 'relative' }}>
        <div
          style={{
            width: '92px',
            height: '92px',
            borderRadius: '50%',
            background: 'linear-gradient(135deg, #3b82f6, #6366f1)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: '0 12px 30px -6px rgba(59, 130, 246, 0.5)',
            position: 'relative',
            zIndex: 1,
          }}
        >
          <User size={44} color="#fff" />
        </div>

        {/* Ringing / audio activity pulse indicator */}
        {callStatus === 'ringing' && (
          <div
            style={{
              position: 'absolute',
              inset: '-12px',
              borderRadius: '50%',
              border: '2px solid rgba(59, 130, 246, 0.6)',
              animation: 'ripple 1.5s infinite ease-out',
            }}
          />
        )}
      </div>

      {/* Caller Info & Duration */}
      <div style={{ textAlign: 'center', zIndex: 1 }}>
        <h3
          style={{
            fontSize: '1.45rem',
            fontWeight: 700,
            letterSpacing: '-0.3px',
            marginBottom: '6px',
            fontFamily: "'JetBrains Mono', monospace",
          }}
        >
          {targetName}
        </h3>

        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            padding: '4px 12px',
            borderRadius: 'var(--radius-full)',
            background: callStatus === 'open' ? 'rgba(16, 185, 129, 0.15)' : 'rgba(59, 130, 246, 0.15)',
            color: callStatus === 'open' ? '#34d399' : '#60a5fa',
            fontSize: '0.8rem',
            fontWeight: 600,
            marginBottom: '10px',
          }}
        >
          <span
            style={{
              width: '6px',
              height: '6px',
              borderRadius: '50%',
              background: 'currentColor',
            }}
          />
          {getStatusText()}
        </div>

        {/* Live Call Duration */}
        <div
          style={{
            fontSize: '1.75rem',
            fontWeight: 700,
            color: '#fff',
            fontFamily: "'JetBrains Mono', monospace",
            letterSpacing: '2px',
          }}
        >
          {callStatus === 'open' ? formatDuration(callDuration) : '00:00'}
        </div>
      </div>

      {/* Microphone Activity Level Meter */}
      {callStatus === 'open' && (
        <div style={{ width: '100%', zIndex: 1 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: '0.72rem',
              color: 'var(--text-muted)',
              marginBottom: '6px',
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
              <Radio size={12} /> Mic Activity
            </span>
            <span>{isMuted ? 'Muted' : `${micLevel}%`}</span>
          </div>
          <div
            style={{
              width: '100%',
              height: '6px',
              borderRadius: '9999px',
              background: 'rgba(255, 255, 255, 0.08)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                width: `${micLevel}%`,
                height: '100%',
                background: isMuted
                  ? 'var(--status-error)'
                  : 'linear-gradient(90deg, #10b981, #06b6d4)',
                transition: 'width 0.1s ease',
              }}
            />
          </div>
        </div>
      )}

      {/* Control Buttons Grid */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(3, 1fr)',
          gap: '12px',
          width: '100%',
          zIndex: 1,
        }}
      >
        {/* Mute Button */}
        <button
          onClick={onToggleMute}
          title={isMuted ? 'Unmute microphone' : 'Mute microphone'}
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '8px',
            padding: '12px 8px',
            borderRadius: 'var(--radius-md)',
            background: isMuted ? 'rgba(239, 68, 68, 0.2)' : 'var(--bg-surface)',
            border: isMuted ? '1px solid #ef4444' : '1px solid var(--border-color)',
            color: isMuted ? '#ef4444' : 'var(--text-primary)',
          }}
        >
          {isMuted ? <MicOff size={22} /> : <Mic size={22} />}
          <span style={{ fontSize: '0.72rem', fontWeight: 600 }}>
            {isMuted ? 'Unmute' : 'Mute'}
          </span>
        </button>

        {/* Hold Button */}
        <button
          onClick={onToggleHold}
          title={isOnHold ? 'Resume Call' : 'Hold Call'}
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '8px',
            padding: '12px 8px',
            borderRadius: 'var(--radius-md)',
            background: isOnHold ? 'rgba(245, 158, 11, 0.2)' : 'var(--bg-surface)',
            border: isOnHold ? '1px solid #f59e0b' : '1px solid var(--border-color)',
            color: isOnHold ? '#f59e0b' : 'var(--text-primary)',
          }}
        >
          {isOnHold ? <Play size={22} /> : <Pause size={22} />}
          <span style={{ fontSize: '0.72rem', fontWeight: 600 }}>
            {isOnHold ? 'Resume' : 'Hold'}
          </span>
        </button>

        {/* In-Call Keypad Toggle Button */}
        <button
          onClick={onToggleKeypad}
          title="Toggle DTMF Dialpad"
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '8px',
            padding: '12px 8px',
            borderRadius: 'var(--radius-md)',
            background: showKeypad ? 'rgba(99, 102, 241, 0.2)' : 'var(--bg-surface)',
            border: showKeypad ? '1px solid var(--accent-indigo)' : '1px solid var(--border-color)',
            color: showKeypad ? 'var(--accent-indigo)' : 'var(--text-primary)',
          }}
        >
          <Grid size={22} />
          <span style={{ fontSize: '0.72rem', fontWeight: 600 }}>Keypad</span>
        </button>
      </div>

      {/* Hangup Button */}
      <button
        onClick={onHangup}
        className="call-btn-hangup"
        style={{ zIndex: 1 }}
      >
        <PhoneOff size={22} fill="currentColor" />
        <span>End Call</span>
      </button>
    </div>
  );
}
