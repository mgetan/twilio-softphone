import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Navbar } from './components/Navbar';
import { Dialpad } from './components/Dialpad';
import { ActiveCallCard } from './components/ActiveCallCard';
import { IncomingCallModal } from './components/IncomingCallModal';
import { RecentCalls } from './components/RecentCalls';
import { Contacts } from './components/Contacts';
import { VoicemailList } from './components/VoicemailList';
import { AudioSettingsModal } from './components/AudioSettingsModal';
import { TwilioConfigGuide } from './components/TwilioConfigGuide';
import { PasscodeModal } from './components/PasscodeModal';
import { useTwilioDevice } from './hooks/useTwilioDevice';
import { mergeCallHistory } from './utils/callHistory';
import { AlertCircle, FlaskConical } from 'lucide-react';

export default function App() {
  const [identity] = useState('agent-1');
  const [hasPasscode, setHasPasscode] = useState(false);
  const [passcodePolicyWarning, setPasscodePolicyWarning] = useState(null);
  const [isSimulatedMode, setIsSimulatedMode] = useState(false);
  const [activeTab, setActiveTab] = useState('dialer');
  const [showAudioSettings, setShowAudioSettings] = useState(false);
  const [showInCallKeypad, setShowInCallKeypad] = useState(false);
  const [lastDialedNumber, setLastDialedNumber] = useState('');
  const [voicemailCount, setVoicemailCount] = useState(0);
  const [cloudCalls, setCloudCalls] = useState([]);
  const [callsLoading, setCallsLoading] = useState(false);
  const [callsError, setCallsError] = useState(null);
  const [callHistory, setCallHistory] = useState(() => {
    try {
      const saved = localStorage.getItem('twilio_call_history');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Check backend configuration and passcode policy status on mount
  useEffect(() => {
    let isMounted = true;
    const checkConfig = async () => {
      try {
        const res = await fetch('/api/config-check', { credentials: 'include' });
        if (res.ok) {
          const data = await res.json();
          if (isMounted) {
            setHasPasscode(Boolean(data.requiresPasscode));
            if (!data.configured) {
              setActiveTab('setup');
            }
            if (data.passcodePolicy && !data.passcodePolicy.isStrong) {
              setPasscodePolicyWarning(data.passcodePolicy.warning);
            } else {
              setPasscodePolicyWarning(null);
            }
          }
        }
      } catch (err) {
        console.warn('Failed to fetch config check:', err);
      }
    };
    checkConfig();
    return () => {
      isMounted = false;
    };
  }, []);

  // Record call history (outbound & inbound)
  const handleCallRecord = useCallback((callRecord) => {
    setCallHistory((prev) => {
      const updated = [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          ...callRecord,
        },
        ...prev,
      ];
      try {
        localStorage.setItem('twilio_call_history', JSON.stringify(updated.slice(0, 50)));
      } catch (_) {}
      return updated;
    });
  }, []);

  const {
    device,
    deviceStatus,
    errorMessage,
    activeCall,
    callStatus,
    callDuration,
    isMuted,
    isOnHold,
    incomingCall,
    activeCallInfo,
    audioDevices,
    makeCall,
    hangupCall,
    acceptIncoming,
    rejectIncoming,
    toggleMute,
    toggleHold,
    updateAudioDevices,
    sendDtmf,
    initDevice,
    lockDevice,
    refreshAudioDevices,
    triggerSimulatedIncoming,
  } = useTwilioDevice(identity, isSimulatedMode, '', handleCallRecord);

  const [cloudCallsNextPageToken, setCloudCallsNextPageToken] = useState(null);
  const [hasMoreCloudCalls, setHasMoreCloudCalls] = useState(false);
  const [loadingMoreCalls, setLoadingMoreCalls] = useState(false);

  // Sync calls from Twilio Cloud API using session authentication
  const fetchCloudCalls = useCallback(async (isNextPage = false) => {
    if (isSimulatedMode) return;
    if (isNextPage) {
      if (!cloudCallsNextPageToken || loadingMoreCalls) return;
      setLoadingMoreCalls(true);
    } else {
      setCallsLoading(true);
      setCallsError(null);
    }

    try {
      let url = '/api/calls?pageSize=20';
      if (isNextPage && cloudCallsNextPageToken) {
        url += `&pageToken=${encodeURIComponent(cloudCallsNextPageToken)}`;
      }
      const res = await fetch(url, {
        credentials: 'include',
      });
      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || 'Failed to sync calls from Twilio');
      }

      if (isNextPage) {
        setCloudCalls((prev) => [...prev, ...(data.calls || [])]);
      } else {
        setCloudCalls(data.calls || []);
      }
      setCloudCallsNextPageToken(data.nextPageToken || null);
      setHasMoreCloudCalls(Boolean(data.hasMore));
    } catch (err) {
      console.warn('[Calls fetch warning]:', err.message);
      if (!isNextPage) {
        setCallsError(err.message);
      }
    } finally {
      if (isNextPage) {
        setLoadingMoreCalls(false);
      } else {
        setCallsLoading(false);
      }
    }
  }, [isSimulatedMode, cloudCallsNextPageToken, loadingMoreCalls]);

  // Automatically fetch cloud calls when viewing Recent Calls or when device becomes ready
  useEffect(() => {
    if (!isSimulatedMode && (activeTab === 'recent' || deviceStatus === 'ready')) {
      fetchCloudCalls(false);
    }
  }, [activeTab, deviceStatus, isSimulatedMode]);

  const mergedCalls = useMemo(() => {
    if (isSimulatedMode) {
      return mergeCallHistory([], callHistory);
    }
    return mergeCallHistory(cloudCalls, callHistory);
  }, [cloudCalls, callHistory, isSimulatedMode]);

  // Fetch voicemail count when device becomes ready using session cookie
  useEffect(() => {
    if (isSimulatedMode || deviceStatus !== 'ready') return;
    let isMounted = true;
    const fetchVoicemailCount = async () => {
      try {
        const res = await fetch('/api/recordings', {
          credentials: 'include',
        });
        if (res.ok) {
          const data = await res.json();
          if (isMounted && data.recordings) {
            setVoicemailCount(data.recordings.length);
          }
        }
      } catch (err) {
        console.warn('Failed to fetch initial voicemail count:', err);
      }
    };
    fetchVoicemailCount();
    return () => {
      isMounted = false;
    };
  }, [deviceStatus, isSimulatedMode]);

  // Lock softphone: calls /api/logout, destroys session cookie, and locks device
  const handleLock = useCallback(async () => {
    try {
      await fetch('/api/logout', {
        method: 'POST',
        credentials: 'include',
      });
    } catch (_) {}
    lockDevice();
  }, [lockDevice]);

  // Save identity
  const handleIdentityChange = (newIdentity) => {
    setIdentity(newIdentity);
    try {
      localStorage.setItem('twilio_agent_identity', newIdentity);
    } catch (_) {}
  };

  const handleMakeCall = (number) => {
    setLastDialedNumber(number);
    makeCall(number, handleCallRecord);
  };

  const handleSelectNumber = (number) => {
    setActiveTab('dialer');
    handleMakeCall(number);
  };

  const handleClearHistory = () => {
    setCallHistory([]);
    try {
      localStorage.removeItem('twilio_call_history');
    } catch (_) {}
  };

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      {/* Top Navigation */}
      <Navbar
        identity={identity}
        onIdentityChange={handleIdentityChange}
        deviceStatus={deviceStatus}
        isSimulatedMode={isSimulatedMode}
        onToggleSimulatedMode={() => setIsSimulatedMode((prev) => !prev)}
        onOpenAudioSettings={() => setShowAudioSettings(true)}
        onOpenSetupGuide={() => setActiveTab('setup')}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        voicemailCount={voicemailCount}
        onLock={handleLock}
        hasPasscode={hasPasscode}
      />

      {/* Main Content Area */}
      <main style={{ flex: 1, padding: '36px 20px', maxWidth: '1100px', width: '100%', margin: '0 auto' }}>
        {/* Passcode Complexity Policy Warning Banner */}
        {passcodePolicyWarning && !isSimulatedMode && (
          <div
            style={{
              maxWidth: '580px',
              margin: '0 auto 20px auto',
              padding: '10px 16px',
              borderRadius: 'var(--radius-md)',
              background: 'rgba(245, 158, 11, 0.12)',
              border: '1px solid rgba(245, 158, 11, 0.35)',
              color: '#fbbf24',
              fontSize: '0.82rem',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
            }}
          >
            <AlertCircle size={18} color="#f59e0b" style={{ flexShrink: 0 }} />
            <span>
              <strong>Passcode Policy Warning:</strong> {passcodePolicyWarning}. Set a stronger 16+ character phrase in <code>APP_PASSCODE</code>.
            </span>
          </div>
        )}

        {/* Notice banner if credentials are not configured yet */}
        {deviceStatus === 'error' && !isSimulatedMode && activeTab !== 'setup' && (
          <div
            style={{
              maxWidth: '580px',
              margin: '0 auto 28px auto',
              padding: '14px 18px',
              borderRadius: 'var(--radius-md)',
              background: 'rgba(239, 68, 68, 0.12)',
              border: '1px solid rgba(239, 68, 68, 0.35)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <AlertCircle size={20} color="#ef4444" style={{ flexShrink: 0 }} />
              <div>
                <span style={{ fontSize: '0.85rem', fontWeight: 600, color: '#fff' }}>
                  {errorMessage || 'Twilio Device Connection Error'}
                </span>
                <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                  Click retry to reconnect, or check your Twilio configuration in Settings.
                </p>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '8px', flexShrink: 0 }}>
              <button
                onClick={handleLock}
                style={{
                  padding: '6px 12px',
                  borderRadius: 'var(--radius-full)',
                  background: 'var(--accent-indigo)',
                  color: '#fff',
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  border: 'none',
                }}
              >
                Re-enter Passcode
              </button>
              <button
                onClick={() => initDevice()}
                style={{
                  padding: '6px 12px',
                  borderRadius: 'var(--radius-full)',
                  background: 'rgba(255, 255, 255, 0.08)',
                  color: '#fff',
                  border: '1px solid var(--border-color)',
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Retry
              </button>
            </div>
          </div>
        )}

        {/* If Active Call is ongoing: show Active Call card */}
        {activeCall ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', alignItems: 'center' }}>
            <ActiveCallCard
              callStatus={callStatus}
              callDuration={callDuration}
              isMuted={isMuted}
              isOnHold={isOnHold}
              activeCallInfo={activeCallInfo}
              onHangup={hangupCall}
              onToggleMute={toggleMute}
              onToggleHold={toggleHold}
              showKeypad={showInCallKeypad}
              onToggleKeypad={() => setShowInCallKeypad(!showInCallKeypad)}
              audioDeviceId={audioDevices.selectedInput}
            />

            {/* In-Call Keypad for DTMF navigation */}
            {showInCallKeypad && (
              <Dialpad
                activeCall={activeCall}
                onSendDtmf={sendDtmf}
                onMakeCall={() => {}}
                isSimulatedMode={isSimulatedMode}
              />
            )}
          </div>
        ) : (
          /* Normal Tab views */
          <>
            {activeTab === 'dialer' && (
              <Dialpad
                onMakeCall={handleMakeCall}
                activeCall={activeCall}
                onSendDtmf={sendDtmf}
                lastDialedNumber={lastDialedNumber}
                onTriggerTestIncoming={() => triggerSimulatedIncoming()}
                isSimulatedMode={isSimulatedMode}
              />
            )}

            {activeTab === 'recent' && (
              <RecentCalls
                calls={mergedCalls}
                onSelectNumber={handleSelectNumber}
                onClearHistory={handleClearHistory}
                onRefresh={!isSimulatedMode ? () => fetchCloudCalls(false) : null}
                onLoadMore={!isSimulatedMode ? () => fetchCloudCalls(true) : null}
                hasMore={hasMoreCloudCalls}
                loadingMore={loadingMoreCalls}
                loading={callsLoading}
                error={!isSimulatedMode ? callsError : null}
                hasLocalCalls={callHistory.length > 0}
              />
            )}

            {activeTab === 'voicemails' && (
              <VoicemailList
                onSelectNumber={handleSelectNumber}
                onVoicemailCountChange={setVoicemailCount}
                isSimulatedMode={isSimulatedMode}
              />
            )}

            {activeTab === 'contacts' && (
              <Contacts onSelectContact={handleSelectNumber} />
            )}

            {activeTab === 'setup' && (
              <TwilioConfigGuide onRefreshDevice={initDevice} />
            )}
          </>
        )}
      </main>

      {/* Passcode Lock Modal */}
      <PasscodeModal
        isOpen={deviceStatus === 'locked' && !isSimulatedMode}
        onSuccess={() => initDevice()}
      />

      {/* Floating Incoming Call Modal Alert */}
      <IncomingCallModal
        incomingCall={incomingCall}
        onAccept={acceptIncoming}
        onReject={rejectIncoming}
      />

      {/* Audio & Mic Settings Modal */}
      <AudioSettingsModal
        isOpen={showAudioSettings}
        onClose={() => setShowAudioSettings(false)}
        audioDevices={audioDevices}
        onRefreshDevices={refreshAudioDevices}
        onSaveAudioDevices={updateAudioDevices}
      />
    </div>
  );
}
