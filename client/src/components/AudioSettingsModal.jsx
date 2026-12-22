import React, { useState, useEffect } from 'react';
import { Mic, Volume2, Bell, Radio, Check, X, RefreshCw } from 'lucide-react';
import { MicAudioMeter } from '../utils/audioMeter';
import { playDtmfTone, startRinging, stopRinging } from '../utils/dtmf';

export function AudioSettingsModal({
  isOpen,
  onClose,
  audioDevices,
  onRefreshDevices,
  onSaveAudioDevices,
}) {
  const [selectedInput, setSelectedInput] = useState('');
  const [selectedOutput, setSelectedOutput] = useState('');
  const [micTestLevel, setMicTestLevel] = useState(0);
  const [isTestingMic, setIsTestingMic] = useState(false);
  const [isPlayingRingTest, setIsPlayingRingTest] = useState(false);

  const handleSaveAndClose = () => {
    if (onSaveAudioDevices) {
      onSaveAudioDevices(selectedInput, selectedOutput);
    }
    onClose();
  };

  useEffect(() => {
    if (audioDevices.inputs.length > 0 && !selectedInput) {
      setSelectedInput(audioDevices.selectedInput || audioDevices.inputs[0].deviceId);
    }
    if (audioDevices.outputs.length > 0 && !selectedOutput) {
      setSelectedOutput(audioDevices.selectedOutput || audioDevices.outputs[0].deviceId);
    }
  }, [audioDevices, selectedInput, selectedOutput]);

  // Handle microphone testing
  useEffect(() => {
    let meter = null;
    if (isOpen && isTestingMic) {
      meter = new MicAudioMeter((level) => {
        setMicTestLevel(level);
      });
      meter.start(selectedInput);
    } else {
      setMicTestLevel(0);
    }

    return () => {
      if (meter) meter.stop();
    };
  }, [isOpen, isTestingMic, selectedInput]);

  useEffect(() => {
    if (!isOpen) {
      setIsTestingMic(false);
      stopRinging();
      setIsPlayingRingTest(false);
    }
  }, [isOpen]);

  const toggleRingtoneTest = () => {
    if (isPlayingRingTest) {
      stopRinging();
      setIsPlayingRingTest(false);
    } else {
      startRinging();
      setIsPlayingRingTest(true);
      setTimeout(() => {
        stopRinging();
        setIsPlayingRingTest(false);
      }, 4000);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="incoming-overlay">
      <div
        className="incoming-card"
        style={{
          maxWidth: '440px',
          textAlign: 'left',
          padding: '28px',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: '20px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Volume2 size={20} color="var(--accent-cyan)" />
            <h3 style={{ fontSize: '1.2rem', fontWeight: 700 }}>Audio & Device Settings</h3>
          </div>
          <button onClick={onClose} style={{ color: 'var(--text-muted)' }}>
            <X size={20} />
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* Microphone Selector */}
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
              <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                Microphone (Input Device)
              </label>
              <button
                onClick={onRefreshDevices}
                title="Refresh Devices"
                style={{
                  fontSize: '0.72rem',
                  color: 'var(--accent-indigo)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                <RefreshCw size={12} /> Refresh
              </button>
            </div>
            <select
              value={selectedInput}
              onChange={(e) => setSelectedInput(e.target.value)}
              style={{
                width: '100%',
                padding: '10px 12px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border-color)',
                color: '#fff',
                fontSize: '0.85rem',
              }}
            >
              {audioDevices.inputs.length === 0 ? (
                <option value="">Default Microphone</option>
              ) : (
                audioDevices.inputs.map((dev) => (
                  <option key={dev.deviceId} value={dev.deviceId}>
                    {dev.label || `Microphone (${dev.deviceId.slice(0, 8)}...)`}
                  </option>
                ))
              )}
            </select>
          </div>

          {/* Microphone Live Test Meter */}
          <div
            style={{
              padding: '14px',
              borderRadius: 'var(--radius-md)',
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-color)',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: '10px',
              }}
            >
              <span style={{ fontSize: '0.8rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Mic size={15} color="var(--accent-cyan)" /> Mic Input Test
              </span>
              <button
                onClick={() => setIsTestingMic(!isTestingMic)}
                style={{
                  padding: '4px 10px',
                  borderRadius: 'var(--radius-full)',
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  background: isTestingMic ? 'rgba(239, 68, 68, 0.2)' : 'rgba(16, 185, 129, 0.2)',
                  color: isTestingMic ? '#ef4444' : '#10b981',
                  border: isTestingMic ? '1px solid #ef4444' : '1px solid #10b981',
                }}
              >
                {isTestingMic ? 'Stop Test' : 'Test Microphone'}
              </button>
            </div>

            {isTestingMic && (
              <div>
                <div
                  style={{
                    width: '100%',
                    height: '8px',
                    borderRadius: '9999px',
                    background: 'rgba(255, 255, 255, 0.08)',
                    overflow: 'hidden',
                    marginBottom: '6px',
                  }}
                >
                  <div
                    style={{
                      width: `${micTestLevel}%`,
                      height: '100%',
                      background: 'linear-gradient(90deg, #10b981, #06b6d4, #f59e0b)',
                      transition: 'width 0.08s ease',
                    }}
                  />
                </div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                  Speak into your microphone — the bar will bounce in real-time.
                </div>
              </div>
            )}
          </div>

          {/* Speakers / Audio Output */}
          <div>
            <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)', display: 'block', marginBottom: '6px' }}>
              Speaker / Headphones (Output Device)
            </label>
            <select
              value={selectedOutput}
              onChange={(e) => setSelectedOutput(e.target.value)}
              style={{
                width: '100%',
                padding: '10px 12px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border-color)',
                color: '#fff',
                fontSize: '0.85rem',
              }}
            >
              {audioDevices.outputs.length === 0 ? (
                <option value="">System Default Audio Output</option>
              ) : (
                audioDevices.outputs.map((dev) => (
                  <option key={dev.deviceId} value={dev.deviceId}>
                    {dev.label || `Speaker (${dev.deviceId.slice(0, 8)}...)`}
                  </option>
                ))
              )}
            </select>
          </div>

          {/* Ringtone Audio Test */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '12px 14px',
              borderRadius: 'var(--radius-md)',
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-color)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Bell size={16} color="var(--accent-indigo)" />
              <span style={{ fontSize: '0.82rem', fontWeight: 600 }}>Ringtone Audio Output</span>
            </div>

            <button
              onClick={toggleRingtoneTest}
              style={{
                padding: '6px 12px',
                borderRadius: 'var(--radius-sm)',
                background: isPlayingRingTest ? 'rgba(239, 68, 68, 0.2)' : 'rgba(99, 102, 241, 0.15)',
                color: isPlayingRingTest ? '#ef4444' : 'var(--accent-indigo)',
                fontSize: '0.75rem',
                fontWeight: 600,
                border: isPlayingRingTest ? '1px solid #ef4444' : '1px solid var(--accent-indigo)',
              }}
            >
              {isPlayingRingTest ? 'Stop Ringing' : 'Play Test Ring'}
            </button>
          </div>
        </div>

        <button
          onClick={handleSaveAndClose}
          style={{
            marginTop: '24px',
            width: '100%',
            padding: '12px',
            borderRadius: 'var(--radius-md)',
            background: 'var(--accent-indigo)',
            color: '#fff',
            fontWeight: 600,
            fontSize: '0.9rem',
          }}
        >
          Save & Close
        </button>
      </div>
    </div>
  );
}
