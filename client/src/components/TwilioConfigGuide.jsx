import React, { useState, useEffect, useRef } from 'react';
import {
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Sparkles,
  MessageSquare,
  Mic,
  Square,
  Upload,
  Trash2,
  Volume2,
  FileText,
  Save,
} from 'lucide-react';

function encodeWavFromAudioBuffer(audioBuffer) {
  const numChannels = 1;
  const sampleRate = audioBuffer.sampleRate;
  const channelData = audioBuffer.getChannelData(0);
  const buffer = new ArrayBuffer(44 + channelData.length * 2);
  const view = new DataView(buffer);

  const writeString = (offset, str) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + channelData.length * 2, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * 2, true);
  view.setUint16(32, numChannels * 2, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, channelData.length * 2, true);

  let offset = 44;
  for (let i = 0; i < channelData.length; i++) {
    const s = Math.max(-1, Math.min(1, channelData[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return new Blob([view], { type: 'audio/wav' });
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || '');
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

export function TwilioConfigGuide({ onRefreshDevice }) {
  const [configStatus, setConfigStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isEditingTwilio, setIsEditingTwilio] = useState(false);

  // Twilio Account Connection Form State
  const [selectedPhoneNumber, setSelectedPhoneNumber] = useState('');
  const [savingTwilio, setSavingTwilio] = useState(false);
  const [twilioError, setTwilioError] = useState(null);
  const [twilioSuccess, setTwilioSuccess] = useState(null);

  // Missed-Call & Voicemail Settings Form State
  const [notificationPhone, setNotificationPhone] = useState('');
  const [missedCallSmsBody, setMissedCallSmsBody] = useState('');
  const [voicemailGreetingMode, setVoicemailGreetingMode] = useState('text');
  const [missedCallVoiceGreeting, setMissedCallVoiceGreeting] = useState('');
  const [hasSavedAudio, setHasSavedAudio] = useState(false);
  const [audioPreviewUrl, setAudioPreviewUrl] = useState('');
  const [pendingAudioBase64, setPendingAudioBase64] = useState('');
  const [pendingAudioType, setPendingAudioType] = useState('');
  const [clearGreetingAudio, setClearGreetingAudio] = useState(false);

  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsError, setSettingsError] = useState(null);
  const [settingsSuccess, setSettingsSuccess] = useState(null);

  // Browser Microphone Recording State
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const mediaRecorderRef = useRef(null);
  const recordingChunksRef = useRef([]);
  const recordingTimerRef = useRef(null);
  const fileInputRef = useRef(null);

  const fetchConfigStatus = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/config-check', { credentials: 'include' });
      const data = await res.json();
      setConfigStatus(data);
      if (data.details) {
        setSelectedPhoneNumber(data.details.callerId || '');
        setNotificationPhone(data.details.notificationPhoneNumber || '');
        setMissedCallSmsBody(
          data.details.missedCallSmsBody ||
            'Hi, sorry we missed your call! How can we help you today?'
        );
        setMissedCallVoiceGreeting(
          data.details.missedCallVoiceGreeting ||
            'Hi, we missed your call. We have sent you a text message. Please leave a message after the beep, and we will get back to you shortly.'
        );
        setVoicemailGreetingMode(data.details.voicemailGreetingMode || 'text');
        const hasAudio = Boolean(data.details.hasGreetingAudio);
        setHasSavedAudio(hasAudio);
        if (hasAudio) {
          setAudioPreviewUrl(`/api/greeting-audio?t=${Date.now()}`);
        } else {
          setAudioPreviewUrl('');
        }
      }
      if (!data.configured) {
        setIsEditingTwilio(true);
      }
    } catch (err) {
      console.warn('Failed to fetch config status:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchConfigStatus();
    return () => {
      if (recordingTimerRef.current) {
        clearInterval(recordingTimerRef.current);
      }
    };
  }, []);

  const handleSaveTwilio = async (e) => {
    e.preventDefault();
    setTwilioError(null);
    setTwilioSuccess(null);
    setSavingTwilio(true);

    try {
      const res = await fetch('/api/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          notificationPhoneNumber: notificationPhone,
          selectedPhoneNumber,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to configure Twilio softphone.');
      }

      setTwilioSuccess(
        data.callerId
          ? `Connected successfully. Active phone number: ${data.callerId}`
          : 'Connected successfully. Twilio credentials saved.'
      );

      await fetchConfigStatus();
      setIsEditingTwilio(false);
      if (onRefreshDevice) {
        onRefreshDevice();
      }
    } catch (err) {
      setTwilioError(err.message || 'Setup error');
    } finally {
      setSavingTwilio(false);
    }
  };

  const handleStartRecording = async () => {
    setSettingsError(null);
    setSettingsSuccess(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream);
      recordingChunksRef.current = [];

      mediaRecorder.ondataavailable = (evt) => {
        if (evt.data && evt.data.size > 0) {
          recordingChunksRef.current.push(evt.data);
        }
      };

      mediaRecorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (recordingTimerRef.current) {
          clearInterval(recordingTimerRef.current);
        }
        try {
          const rawBlob = new Blob(recordingChunksRef.current);
          const arrayBuf = await rawBlob.arrayBuffer();
          const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
          const decoded = await audioCtx.decodeAudioData(arrayBuf);
          const wavBlob = encodeWavFromAudioBuffer(decoded);
          await audioCtx.close();

          const b64 = await blobToBase64(wavBlob);
          setPendingAudioBase64(b64);
          setPendingAudioType('audio/wav');
          setClearGreetingAudio(false);
          setAudioPreviewUrl(URL.createObjectURL(wavBlob));
          setVoicemailGreetingMode('audio');
        } catch (err) {
          setSettingsError(`Could not process recorded audio: ${err.message}`);
        }
      };

      mediaRecorderRef.current = mediaRecorder;
      mediaRecorder.start();
      setIsRecording(true);
      setRecordingSeconds(0);
      recordingTimerRef.current = setInterval(() => {
        setRecordingSeconds((s) => s + 1);
      }, 1000);
    } catch (err) {
      setSettingsError(`Microphone access denied or unavailable: ${err.message}`);
    }
  };

  const handleStopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
    }
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSettingsError(null);
    setSettingsSuccess(null);

    if (file.size > 2.5 * 1024 * 1024) {
      setSettingsError('Audio file is too large. Please upload a file under 2.5 MB.');
      return;
    }

    const lowerName = file.name.toLowerCase();
    let mimeType = file.type;
    if (!mimeType || mimeType === 'application/octet-stream') {
      mimeType = lowerName.endsWith('.mp3') ? 'audio/mpeg' : 'audio/wav';
    }
    if (
      mimeType !== 'audio/wav' &&
      mimeType !== 'audio/x-wav' &&
      mimeType !== 'audio/mpeg' &&
      mimeType !== 'audio/mp3'
    ) {
      setSettingsError('Please upload a .wav or .mp3 audio file.');
      return;
    }

    try {
      const b64 = await blobToBase64(file);
      setPendingAudioBase64(b64);
      setPendingAudioType(mimeType);
      setClearGreetingAudio(false);
      setAudioPreviewUrl(URL.createObjectURL(file));
      setVoicemailGreetingMode('audio');
    } catch (err) {
      setSettingsError(`Failed to read audio file: ${err.message}`);
    }
  };

  const handleRemoveAudio = () => {
    setPendingAudioBase64('');
    setPendingAudioType('');
    setAudioPreviewUrl('');
    setHasSavedAudio(false);
    setClearGreetingAudio(true);
    setVoicemailGreetingMode('text');
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    setSettingsError(null);
    setSettingsSuccess(null);

    if (voicemailGreetingMode === 'audio' && !pendingAudioBase64 && !hasSavedAudio) {
      setSettingsError('Please record or upload an audio greeting first, or switch to Text Greeting.');
      return;
    }

    setSavingSettings(true);
    try {
      const payload = {
        notificationPhoneNumber: notificationPhone,
        missedCallSmsBody,
        missedCallVoiceGreeting,
        voicemailGreetingMode,
      };

      if (clearGreetingAudio) {
        payload.clearGreetingAudio = true;
      } else if (pendingAudioBase64) {
        payload.greetingAudioBase64 = pendingAudioBase64;
        payload.greetingAudioType = pendingAudioType || 'audio/wav';
      }

      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to save settings.');
      }

      setPendingAudioBase64('');
      setPendingAudioType('');
      setClearGreetingAudio(false);
      setSettingsSuccess('Missed-call SMS and voicemail settings saved.');
      await fetchConfigStatus();
    } catch (err) {
      setSettingsError(err.message || 'Failed to save settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  const isConfigured = Boolean(configStatus?.configured);
  const details = configStatus?.details || {};

  return (
    <div style={{ width: '100%', maxWidth: '680px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {/* Card 1: Missed-Call SMS & Voicemail Settings */}
      <div className="glass-panel" style={{ padding: '28px' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: '20px',
          }}
        >
          <div>
            <h2 style={{ fontSize: '1.35rem', fontWeight: 800, letterSpacing: '-0.3px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <MessageSquare size={20} color="var(--accent-cyan)" />
              Missed-Call SMS & Voicemail Settings
            </h2>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.84rem', marginTop: '4px' }}>
              Customize your missed-call text reply, alert mobile number, and voicemail greeting.
            </p>
          </div>

          <button
            type="button"
            onClick={fetchConfigStatus}
            disabled={loading}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 14px',
              borderRadius: 'var(--radius-full)',
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-color)',
              fontSize: '0.8rem',
              color: 'var(--text-secondary)',
              cursor: 'pointer',
            }}
          >
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
            Refresh
          </button>
        </div>

        <form onSubmit={handleSaveSettings} style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          {settingsError && (
            <div
              style={{
                background: 'rgba(239, 68, 68, 0.1)',
                border: '1px solid rgba(239, 68, 68, 0.3)',
                borderRadius: 'var(--radius-md)',
                padding: '12px 16px',
                color: '#f87171',
                fontSize: '0.86rem',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <AlertCircle size={18} />
              <span>{settingsError}</span>
            </div>
          )}

          {settingsSuccess && (
            <div
              style={{
                background: 'rgba(34, 197, 94, 0.1)',
                border: '1px solid rgba(34, 197, 94, 0.3)',
                borderRadius: 'var(--radius-md)',
                padding: '12px 16px',
                color: '#4ade80',
                fontSize: '0.86rem',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <CheckCircle2 size={18} />
              <span>{settingsSuccess}</span>
            </div>
          )}

          {/* Notification Cell Phone */}
          <div>
            <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '6px' }}>
              Your Cell Phone Number (For Missed Call & Voicemail SMS Alerts)
            </label>
            <input
              type="tel"
              placeholder="+14155552671"
              value={notificationPhone}
              onChange={(e) => setNotificationPhone(e.target.value)}
              style={{
                width: '100%',
                padding: '10px 14px',
                borderRadius: 'var(--radius-md)',
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border-color)',
                color: '#fff',
                fontSize: '0.9rem',
              }}
            />
          </div>

          {/* Missed-Call SMS Body */}
          <div>
            <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '6px' }}>
              Missed-Call Auto-Reply SMS Message
            </label>
            <textarea
              rows={3}
              placeholder="Hi, sorry we missed your call! How can we help you today?"
              value={missedCallSmsBody}
              onChange={(e) => setMissedCallSmsBody(e.target.value)}
              style={{
                width: '100%',
                padding: '10px 14px',
                borderRadius: 'var(--radius-md)',
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border-color)',
                color: '#fff',
                fontSize: '0.9rem',
                resize: 'vertical',
                fontFamily: 'inherit',
              }}
            />
            <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: '4px' }}>
              Automatically texted back to callers when a call is missed, busy, or unanswered.
            </div>
            <div
              style={{
                marginTop: '10px',
                padding: '10px 12px',
                borderRadius: 'var(--radius-sm)',
                background: 'rgba(255, 255, 255, 0.03)',
                border: '1px solid var(--border-color)',
                fontSize: '0.78rem',
                color: 'var(--text-secondary)',
                lineHeight: 1.5,
              }}
            >
              If you also want website chat and ongoing customer messaging alongside your phone line, take a look at{' '}
              <a
                href="https://www.livechat.com/try-livechat?a=AOsSuvtig&utm_campaign=pp_twilio-agy&utm_source=PP&d=21&region=us-south1"
                target="_blank"
                rel="noopener noreferrer"
                style={{ color: 'var(--accent-cyan)', textDecoration: 'underline', fontWeight: 600 }}
              >
                this live chat software
              </a>{' '}
              (affiliate link) — use this link to get a signup discount and see if it works for your business.
            </div>
          </div>

          {/* Voicemail Greeting Mode Selector */}
          <div>
            <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '8px' }}>
              Voicemail Box Greeting
            </label>
            <div style={{ display: 'flex', gap: '10px', marginBottom: '14px' }}>
              <button
                type="button"
                onClick={() => setVoicemailGreetingMode('text')}
                style={{
                  flex: 1,
                  padding: '10px 14px',
                  borderRadius: 'var(--radius-md)',
                  border: voicemailGreetingMode === 'text' ? '1px solid var(--accent-cyan)' : '1px solid var(--border-color)',
                  background: voicemailGreetingMode === 'text' ? 'rgba(6, 182, 212, 0.12)' : 'var(--bg-surface)',
                  color: voicemailGreetingMode === 'text' ? '#fff' : 'var(--text-secondary)',
                  fontSize: '0.85rem',
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  cursor: 'pointer',
                }}
              >
                <FileText size={16} />
                Text Greeting
              </button>

              <button
                type="button"
                onClick={() => setVoicemailGreetingMode('audio')}
                style={{
                  flex: 1,
                  padding: '10px 14px',
                  borderRadius: 'var(--radius-md)',
                  border: voicemailGreetingMode === 'audio' ? '1px solid var(--accent-cyan)' : '1px solid var(--border-color)',
                  background: voicemailGreetingMode === 'audio' ? 'rgba(6, 182, 212, 0.12)' : 'var(--bg-surface)',
                  color: voicemailGreetingMode === 'audio' ? '#fff' : 'var(--text-secondary)',
                  fontSize: '0.85rem',
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  cursor: 'pointer',
                }}
              >
                <Volume2 size={16} />
                Recorded / Uploaded Audio
              </button>
            </div>

            {voicemailGreetingMode === 'text' ? (
              <div>
                <textarea
                  rows={3}
                  placeholder="Hi, we missed your call. We have sent you a text message. Please leave a message after the beep, and we will get back to you shortly."
                  value={missedCallVoiceGreeting}
                  onChange={(e) => setMissedCallVoiceGreeting(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    borderRadius: 'var(--radius-md)',
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-color)',
                    color: '#fff',
                    fontSize: '0.9rem',
                    resize: 'vertical',
                    fontFamily: 'inherit',
                  }}
                />
                <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                  Read aloud to callers using text-to-speech before the voicemail beep.
                </div>
              </div>
            ) : (
              <div
                style={{
                  background: 'var(--bg-surface)',
                  border: '1px solid var(--border-color)',
                  borderRadius: 'var(--radius-md)',
                  padding: '16px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px',
                }}
              >
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
                  {!isRecording ? (
                    <button
                      type="button"
                      onClick={handleStartRecording}
                      style={{
                        padding: '9px 14px',
                        borderRadius: 'var(--radius-md)',
                        background: 'rgba(239, 68, 68, 0.15)',
                        border: '1px solid rgba(239, 68, 68, 0.35)',
                        color: '#f87171',
                        fontSize: '0.84rem',
                        fontWeight: 600,
                        display: 'flex',
                        alignItems: 'center',
                        gap: '7px',
                        cursor: 'pointer',
                      }}
                    >
                      <Mic size={16} />
                      Record Greeting
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleStopRecording}
                      style={{
                        padding: '9px 14px',
                        borderRadius: 'var(--radius-md)',
                        background: '#ef4444',
                        border: 'none',
                        color: '#fff',
                        fontSize: '0.84rem',
                        fontWeight: 700,
                        display: 'flex',
                        alignItems: 'center',
                        gap: '7px',
                        cursor: 'pointer',
                      }}
                    >
                      <Square size={14} fill="#fff" />
                      Stop Recording ({recordingSeconds}s)
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    style={{
                      padding: '9px 14px',
                      borderRadius: 'var(--radius-md)',
                      background: 'var(--bg-secondary)',
                      border: '1px solid var(--border-color)',
                      color: 'var(--text-primary)',
                      fontSize: '0.84rem',
                      fontWeight: 600,
                      display: 'flex',
                      alignItems: 'center',
                      gap: '7px',
                      cursor: 'pointer',
                    }}
                  >
                    <Upload size={16} />
                    Upload MP3 / WAV
                  </button>

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="audio/wav,audio/mpeg,.wav,.mp3"
                    onChange={handleFileUpload}
                    style={{ display: 'none' }}
                  />

                  {(audioPreviewUrl || hasSavedAudio) && (
                    <button
                      type="button"
                      onClick={handleRemoveAudio}
                      style={{
                        padding: '9px 12px',
                        borderRadius: 'var(--radius-md)',
                        background: 'transparent',
                        border: '1px solid var(--border-color)',
                        color: 'var(--text-muted)',
                        fontSize: '0.82rem',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        cursor: 'pointer',
                        marginLeft: 'auto',
                      }}
                    >
                      <Trash2 size={15} />
                      Remove
                    </button>
                  )}
                </div>

                {audioPreviewUrl ? (
                  <div>
                    <audio controls src={audioPreviewUrl} style={{ width: '100%', height: '38px' }} />
                    <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                      {pendingAudioBase64
                        ? 'New audio ready. Click "Save Settings" below to apply.'
                        : 'Saved audio greeting currently active.'}
                    </div>
                  </div>
                ) : (
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                    Record a greeting using your microphone or upload a `.wav` / `.mp3` file (max 2.5 MB).
                  </div>
                )}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button
              type="submit"
              disabled={savingSettings}
              style={{
                padding: '10px 22px',
                borderRadius: 'var(--radius-md)',
                background: 'var(--accent-indigo)',
                border: 'none',
                color: '#fff',
                fontWeight: 700,
                fontSize: '0.9rem',
                cursor: savingSettings ? 'not-allowed' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              {savingSettings ? (
                <>
                  <RefreshCw size={16} className="spin" />
                  <span>Saving...</span>
                </>
              ) : (
                <>
                  <Save size={16} />
                  <span>Save Settings</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>

      {/* Card 2: Twilio Account Connection */}
      <div className="glass-panel" style={{ padding: '28px' }}>
        <div style={{ marginBottom: '20px' }}>
          <h2 style={{ fontSize: '1.3rem', fontWeight: 800, letterSpacing: '-0.3px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Sparkles size={20} color="var(--accent-cyan)" />
            {isConfigured && !isEditingTwilio ? 'Twilio Account Connection' : 'Connect Twilio'}
          </h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.84rem', marginTop: '4px' }}>
            {isConfigured && !isEditingTwilio
              ? 'Your Twilio account is connected to this softphone.'
              : 'Uses the TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN stored in your Cloudflare Worker Secrets to configure your API key, TwiML app, and phone number.'}
          </p>
        </div>

        {!details.hasAccountSid || !details.hasAuthToken ? (
          <div
            style={{
              background: 'rgba(245, 158, 11, 0.1)',
              border: '1px solid rgba(245, 158, 11, 0.35)',
              borderRadius: 'var(--radius-md)',
              padding: '16px 18px',
              color: '#fbbf24',
              fontSize: '0.86rem',
              lineHeight: 1.5,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, marginBottom: '6px' }}>
              <AlertCircle size={18} />
              <span>Cloudflare Secrets Required</span>
            </div>
            <p style={{ margin: 0, color: 'var(--text-secondary)' }}>
              Add <code>TWILIO_ACCOUNT_SID</code> and <code>TWILIO_AUTH_TOKEN</code> in{' '}
              <strong>Cloudflare Dashboard &rarr; Workers &amp; Pages &rarr; Settings &rarr; Variables and Secrets</strong>{' '}
              (or enter them during 1-Click Deploy), then click <strong>Refresh</strong> above.
            </p>
          </div>
        ) : (
          <>
            {isConfigured && !isEditingTwilio && (
              <div>
                <div
                  style={{
                    background: 'rgba(34, 197, 94, 0.08)',
                    border: '1px solid rgba(34, 197, 94, 0.25)',
                    borderRadius: 'var(--radius-md)',
                    padding: '18px',
                    marginBottom: '18px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                    <CheckCircle2 size={20} color="#22c55e" />
                    <div style={{ fontWeight: 700, fontSize: '0.96rem', color: '#22c55e' }}>
                      Twilio Connected
                    </div>
                  </div>

                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                      gap: '12px',
                      paddingTop: '12px',
                      borderTop: '1px solid rgba(255, 255, 255, 0.07)',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: '0.72rem', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 600 }}>
                        Active Phone Number
                      </div>
                      <div style={{ fontSize: '0.95rem', fontWeight: 700, color: '#fff', marginTop: '2px' }}>
                        {details.callerId || 'Auto-Configured'}
                      </div>
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    onClick={() => {
                      setTwilioError(null);
                      setTwilioSuccess(null);
                      setIsEditingTwilio(true);
                    }}
                    style={{
                      padding: '9px 18px',
                      borderRadius: 'var(--radius-md)',
                      background: 'var(--bg-surface)',
                      border: '1px solid var(--border-color)',
                      color: 'var(--text-primary)',
                      fontSize: '0.86rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    Switch Phone Number / Re-sync Twilio
                  </button>
                </div>
              </div>
            )}

            {(!isConfigured || isEditingTwilio) && (
              <form onSubmit={handleSaveTwilio} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                {twilioError && (
                  <div
                    style={{
                      background: 'rgba(239, 68, 68, 0.1)',
                      border: '1px solid rgba(239, 68, 68, 0.3)',
                      borderRadius: 'var(--radius-md)',
                      padding: '12px 16px',
                      color: '#f87171',
                      fontSize: '0.86rem',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                    }}
                  >
                    <AlertCircle size={18} />
                    <span>{twilioError}</span>
                  </div>
                )}

                {twilioSuccess && (
                  <div
                    style={{
                      background: 'rgba(34, 197, 94, 0.1)',
                      border: '1px solid rgba(34, 197, 94, 0.3)',
                      borderRadius: 'var(--radius-md)',
                      padding: '12px 16px',
                      color: '#4ade80',
                      fontSize: '0.86rem',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                    }}
                  >
                    <CheckCircle2 size={18} />
                    <span>{twilioSuccess}</span>
                  </div>
                )}

                <div>
                  <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '6px' }}>
                    Twilio Business Phone Number <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>(Optional)</span>
                  </label>
                  <input
                    type="text"
                    placeholder="Leave blank to auto-detect active Twilio number"
                    value={selectedPhoneNumber}
                    onChange={(e) => setSelectedPhoneNumber(e.target.value.trim())}
                    style={{
                      width: '100%',
                      padding: '10px 14px',
                      borderRadius: 'var(--radius-md)',
                      background: 'var(--bg-secondary)',
                      border: '1px solid var(--border-color)',
                      color: '#fff',
                      fontSize: '0.9rem',
                    }}
                  />
                  <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                    If your Twilio account has multiple phone numbers, enter the specific number (+1XXXXXXXXXX) you want to use.
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', marginTop: '6px' }}>
                  {isConfigured && (
                    <button
                      type="button"
                      onClick={() => setIsEditingTwilio(false)}
                      disabled={savingTwilio}
                      style={{
                        padding: '10px 18px',
                        borderRadius: 'var(--radius-md)',
                        background: 'var(--bg-surface)',
                        border: '1px solid var(--border-color)',
                        color: 'var(--text-secondary)',
                        fontWeight: 600,
                        fontSize: '0.9rem',
                        cursor: 'pointer',
                      }}
                    >
                      Cancel
                    </button>
                  )}

                  <button
                    type="submit"
                    disabled={savingTwilio}
                    style={{
                      padding: '11px 24px',
                      borderRadius: 'var(--radius-md)',
                      background: 'linear-gradient(135deg, #ef4444, #f43f5e)',
                      border: 'none',
                      color: '#fff',
                      fontWeight: 700,
                      fontSize: '0.92rem',
                      cursor: savingTwilio ? 'not-allowed' : 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                    }}
                  >
                    {savingTwilio ? (
                      <>
                        <RefreshCw size={16} className="spin" />
                        <span>Connecting to Twilio...</span>
                      </>
                    ) : (
                      <>
                        <Sparkles size={16} />
                        <span>{isConfigured ? 'Save & Re-sync' : 'Connect Twilio'}</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            )}
          </>
        )}
      </div>
    </div>
  );
}
