import { useState, useEffect, useRef, useCallback } from 'react';
import { Device } from '@twilio/voice-sdk';
import { playDtmfTone, startRinging, stopRinging } from '../utils/dtmf';

export function useTwilioDevice(identity, isSimulatedMode = false, _passcode = '', onCallRecord = null) {
  const [device, setDevice] = useState(null);
  const [deviceStatus, setDeviceStatus] = useState('offline'); // 'offline' | 'registering' | 'ready' | 'in-call' | 'error' | 'locked'
  const [errorMessage, setErrorMessage] = useState(null);
  const [activeCall, setActiveCall] = useState(null);
  const [callStatus, setCallStatus] = useState(null); // 'connecting' | 'ringing' | 'open' | 'closed'
  const [isMuted, setIsMuted] = useState(false);
  const [isOnHold, setIsOnHold] = useState(false);
  const [callDuration, setCallDuration] = useState(0);
  const [incomingCall, setIncomingCall] = useState(null);
  const [activeCallInfo, setActiveCallInfo] = useState(null);
  const [audioDevices, setAudioDevices] = useState({
    inputs: [],
    outputs: [],
    selectedInput: '',
    selectedOutput: '',
  });

  const timerRef = useRef(null);
  const activeCallRef = useRef(null);
  const deviceRef = useRef(null);
  const callStartTimeRef = useRef(null);
  const callStartTimesRef = useRef(new WeakMap());
  const recordedCallsRef = useRef(new WeakSet());
  const onCallRecordRef = useRef(onCallRecord);
  const wasMutedBeforeHoldRef = useRef(false);

  useEffect(() => {
    onCallRecordRef.current = onCallRecord;
  }, [onCallRecord]);

  // Handle call duration timer
  const startCallTimer = useCallback(() => {
    setCallDuration(0);
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => {
      setCallDuration((prev) => prev + 1);
    }, 1000);
  }, []);

  const stopCallTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const handleCallEnd = useCallback(() => {
    stopRinging();
    stopCallTimer();
    callStartTimeRef.current = null;
    setActiveCall(null);
    activeCallRef.current = null;
    setCallStatus(null);
    setDeviceStatus('ready');
    setIsMuted(false);
    setIsOnHold(false);
    wasMutedBeforeHoldRef.current = false;
  }, [stopCallTimer]);

  // Fetch available audio devices
  const refreshAudioDevices = useCallback(async () => {
    try {
      if (!navigator.mediaDevices?.enumerateDevices) return;
      const devices = await navigator.mediaDevices.enumerateDevices();
      const inputs = devices.filter((d) => d.kind === 'audioinput');
      const outputs = devices.filter((d) => d.kind === 'audiooutput');

      setAudioDevices((prev) => ({
        ...prev,
        inputs,
        outputs,
        selectedInput: prev.selectedInput || inputs[0]?.deviceId || '',
        selectedOutput: prev.selectedOutput || outputs[0]?.deviceId || '',
      }));
    } catch (e) {
      console.warn('Audio device enumeration error:', e);
    }
  }, []);

  // Initialize or teardown Twilio Device
  const initDevice = useCallback(async () => {
    if (isSimulatedMode) {
      setDeviceStatus('ready');
      setErrorMessage(null);
      return;
    }

    try {
      setDeviceStatus('registering');
      setErrorMessage(null);

      // Fetch JWT token from backend using secure HttpOnly session cookie
      const params = new URLSearchParams({ identity: identity || 'agent-1' });

      const res = await fetch(`/api/token?${params.toString()}`, {
        credentials: 'include',
      });
      const data = await res.json();

      if (!res.ok) {
        if (res.status === 401) {
          setDeviceStatus('locked');
          setErrorMessage(data.error || 'Passcode required to unlock softphone');
          return;
        }
        throw new Error(data.error || 'Failed to obtain Twilio token from server');
      }

      const token = data.token;

      // Clean up previous device instance if exists
      if (deviceRef.current) {
        deviceRef.current.destroy();
      }

      const newDevice = new Device(token, {
        codecPreferences: ['opus', 'pcmu'],
        enableRingingState: true,
        logLevel: 1,
      });

      deviceRef.current = newDevice;
      setDevice(newDevice);

      newDevice.on('registered', () => {
        console.log('[Twilio] Device registered and ready');
        setDeviceStatus('ready');
      });

      newDevice.on('unregistered', () => {
        console.log('[Twilio] Device unregistered');
        setDeviceStatus('offline');
      });

      newDevice.on('error', (err) => {
        console.error('[Twilio Device Error]:', err);
        setErrorMessage(err.message || 'Twilio Device encountered an error');
        setDeviceStatus('error');
      });

      newDevice.on('incoming', (call) => {
        console.log('[Twilio] Incoming call:', call);
        startRinging();
        setIncomingCall(call);

        const callerNumber = call.parameters?.From || 'Incoming Caller';
        const callTimestamp = new Date().toISOString();

        const recordIncoming = (status, duration = 0) => {
          if (recordedCallsRef.current.has(call)) return;
          recordedCallsRef.current.add(call);
          if (onCallRecordRef.current) {
            onCallRecordRef.current({
              direction: 'inbound',
              from: callerNumber,
              to: identity,
              duration,
              status,
              timestamp: callTimestamp,
            });
          }
        };

        call.on('accept', () => {
          if (!callStartTimesRef.current.has(call)) {
            const now = Date.now();
            callStartTimesRef.current.set(call, now);
            callStartTimeRef.current = now;
          }
        });

        call.on('cancel', () => {
          stopRinging();
          setIncomingCall(null);
          recordIncoming('missed', 0);
        });

        call.on('disconnect', () => {
          stopRinging();
          setIncomingCall(null);
          const startTime = callStartTimesRef.current.get(call) || callStartTimeRef.current;
          const duration = startTime ? Math.round((Date.now() - startTime) / 1000) : 0;
          recordIncoming('completed', duration);
          handleCallEnd();
        });

        call.on('reject', () => {
          stopRinging();
          setIncomingCall(null);
          recordIncoming('declined', 0);
        });
      });

      newDevice.on('tokenWillExpire', async () => {
        console.log('[Twilio] Token will expire soon, refreshing...');
        try {
          const refreshParams = new URLSearchParams({ identity: identity || 'agent-1' });
          const refreshRes = await fetch(`/api/token?${refreshParams.toString()}`, {
            credentials: 'include',
          });
          const refreshData = await refreshRes.json();
          if (refreshData.token) {
            newDevice.updateToken(refreshData.token);
          }
        } catch (e) {
          console.error('[Twilio] Failed to refresh token:', e);
        }
      });

      await newDevice.register();
    } catch (err) {
      console.warn('[Twilio Init Warning]:', err.message);
      setErrorMessage(err.message);
      setDeviceStatus('error');
    }
  }, [identity, isSimulatedMode, handleCallEnd]);

  useEffect(() => {
    initDevice();
    refreshAudioDevices();

    return () => {
      stopRinging();
      if (deviceRef.current) {
        try {
          deviceRef.current.destroy();
        } catch (_) {}
      }
      if (timerRef.current) {
        clearInterval(timerRef.current);
      }
    };
  }, [initDevice, refreshAudioDevices]);

  // Initiate an Outbound Call
  const makeCall = async (destination, onCallRecordParam) => {
    if (!destination) return;
    const recordFn = onCallRecordParam || onCallRecordRef.current;

    if (isSimulatedMode) {
      // Simulation mode
      setDeviceStatus('in-call');
      setCallStatus('ringing');
      startRinging();

      const callInfo = {
        to: destination,
        direction: 'outbound',
        timestamp: new Date().toISOString(),
      };
      setActiveCallInfo(callInfo);

      let recorded = false;
      // Simulate remote pickup after 2.5 seconds
      const simTimer = setTimeout(() => {
        stopRinging();
        setCallStatus('open');
        callStartTimeRef.current = Date.now();
        startCallTimer();
      }, 2500);

      const mockCall = {
        disconnect: () => {
          clearTimeout(simTimer);
          stopRinging();
          if (!recorded && recordFn) {
            recorded = true;
            const duration = callStartTimeRef.current
              ? Math.round((Date.now() - callStartTimeRef.current) / 1000)
              : 0;
            recordFn({
              ...callInfo,
              duration,
              status: 'completed',
            });
          }
          handleCallEnd();
        },
        mute: (muted) => {
          setIsMuted(muted);
        },
        sendDigits: (digit) => {
          playDtmfTone(digit);
        },
      };

      setActiveCall(mockCall);
      activeCallRef.current = mockCall;
      return;
    }

    if (!deviceRef.current) {
      throw new Error('Twilio Device is not initialized. Check your credentials in server/.env');
    }

    try {
      setDeviceStatus('in-call');
      setCallStatus('connecting');

      const params = { To: destination };
      const call = await deviceRef.current.connect({ params });

      setActiveCall(call);
      activeCallRef.current = call;

      const callInfo = {
        to: destination,
        direction: 'outbound',
        timestamp: new Date().toISOString(),
      };
      setActiveCallInfo(callInfo);

      let recorded = false;

      call.on('ringing', (hasEarlyMedia) => {
        console.log('[Twilio Call] Ringing, hasEarlyMedia:', hasEarlyMedia);
        setCallStatus('ringing');
        if (!hasEarlyMedia) {
          startRinging();
        }
      });

      call.on('accept', () => {
        console.log('[Twilio Call] Connected/Accepted');
        stopRinging();
        setCallStatus('open');
        const now = Date.now();
        callStartTimeRef.current = now;
        callStartTimesRef.current.set(call, now);
        startCallTimer();
      });

      call.on('disconnect', () => {
        console.log('[Twilio Call] Disconnected');
        const cb = onCallRecordParam || onCallRecordRef.current;
        if (!recorded && cb) {
          recorded = true;
          const startTime = callStartTimesRef.current.get(call) || callStartTimeRef.current;
          const duration = startTime ? Math.round((Date.now() - startTime) / 1000) : 0;
          cb({
            ...callInfo,
            duration,
            status: 'completed',
          });
        }
        handleCallEnd();
      });

      call.on('error', (error) => {
        console.error('[Twilio Call Error]:', error);
        setErrorMessage(error.message);
        handleCallEnd();
      });

      call.on('mute', (isMuted) => {
        setIsMuted(isMuted);
      });
    } catch (err) {
      console.error('Call connection failed:', err);
      setErrorMessage(err.message);
      handleCallEnd();
    }
  };

  // Hangup active call
  const hangupCall = () => {
    stopRinging();
    if (activeCallRef.current) {
      try {
        activeCallRef.current.disconnect();
      } catch (e) {
        console.warn('Disconnect error:', e);
      }
    }
    handleCallEnd();
  };

  // Accept Incoming Call
  const acceptIncoming = () => {
    stopRinging();
    if (isSimulatedMode || incomingCall?.isSimulated) {
      const callerNumber = incomingCall?.parameters?.From || activeCallInfo?.from || 'Incoming Caller';
      const callTimestamp = new Date().toISOString();
      const startTime = Date.now();
      callStartTimeRef.current = startTime;

      setIncomingCall(null);
      setDeviceStatus('in-call');
      setCallStatus('open');
      startCallTimer();

      let recorded = false;
      const mockCall = {
        disconnect: () => {
          if (!recorded && onCallRecordRef.current) {
            recorded = true;
            const duration = Math.round((Date.now() - startTime) / 1000);
            onCallRecordRef.current({
              direction: 'inbound',
              from: callerNumber,
              to: identity,
              duration,
              status: 'completed',
              timestamp: callTimestamp,
            });
          }
          handleCallEnd();
        },
        mute: (m) => setIsMuted(m),
        sendDigits: (d) => playDtmfTone(d),
      };
      setActiveCall(mockCall);
      activeCallRef.current = mockCall;
      return;
    }

    if (incomingCall) {
      const now = Date.now();
      callStartTimeRef.current = now;
      callStartTimesRef.current.set(incomingCall, now);
      incomingCall.accept();
      setActiveCall(incomingCall);
      activeCallRef.current = incomingCall;
      setActiveCallInfo({
        to: identity,
        from: incomingCall.parameters?.From || 'Incoming Caller',
        direction: 'inbound',
        timestamp: new Date().toISOString(),
      });
      setIncomingCall(null);
      setDeviceStatus('in-call');
      setCallStatus('open');
      startCallTimer();
    }
  };

  // Reject Incoming Call
  const rejectIncoming = () => {
    stopRinging();
    if (incomingCall) {
      if (!recordedCallsRef.current.has(incomingCall) && onCallRecordRef.current) {
        recordedCallsRef.current.add(incomingCall);
        onCallRecordRef.current({
          direction: 'inbound',
          from: incomingCall.parameters?.From || activeCallInfo?.from || 'Incoming Caller',
          to: identity,
          duration: 0,
          status: 'declined',
          timestamp: new Date().toISOString(),
        });
      }
      if (!incomingCall.isSimulated) {
        if (typeof incomingCall.reject === 'function') {
          incomingCall.reject();
        } else if (typeof incomingCall.ignore === 'function') {
          incomingCall.ignore();
        }
      }
    }
    setIncomingCall(null);
  };

  // Toggle Mute
  const toggleMute = () => {
    if (!activeCall) return;
    const nextMute = !isMuted;
    if (typeof activeCall.mute === 'function') {
      activeCall.mute(nextMute);
    }
    setIsMuted(nextMute);
  };

  // Toggle Hold
  const toggleHold = () => {
    if (!activeCallRef.current && !activeCall) return;
    const nextHold = !isOnHold;
    setIsOnHold(nextHold);

    if (nextHold) {
      wasMutedBeforeHoldRef.current = isMuted;
      if (typeof activeCallRef.current?.mute === 'function') {
        activeCallRef.current.mute(true);
      } else if (typeof activeCall?.mute === 'function') {
        activeCall.mute(true);
      }
      setIsMuted(true);
    } else {
      const restoreMute = wasMutedBeforeHoldRef.current;
      if (typeof activeCallRef.current?.mute === 'function') {
        activeCallRef.current.mute(restoreMute);
      } else if (typeof activeCall?.mute === 'function') {
        activeCall.mute(restoreMute);
      }
      setIsMuted(restoreMute);
    }
  };

  // Update selected audio devices on the device
  const updateAudioDevices = useCallback(async (inputId, outputId) => {
    setAudioDevices((prev) => ({
      ...prev,
      selectedInput: inputId || prev.selectedInput,
      selectedOutput: outputId || prev.selectedOutput,
    }));

    if (deviceRef.current?.audio) {
      try {
        if (inputId && typeof deviceRef.current.audio.setInputDevice === 'function') {
          await deviceRef.current.audio.setInputDevice(inputId);
        }
      } catch (err) {
        console.warn('Failed to set Twilio audio input device:', err);
      }

      try {
        if (outputId && deviceRef.current.audio.speakerDevices?.set) {
          await deviceRef.current.audio.speakerDevices.set(outputId);
        }
      } catch (err) {
        console.warn('Failed to set Twilio audio output device:', err);
      }
    }
  }, []);

  // Send DTMF Digits
  const sendDtmf = (digit) => {
    playDtmfTone(digit);
    if (activeCall && typeof activeCall.sendDigits === 'function') {
      try {
        activeCall.sendDigits(digit);
      } catch (err) {
        console.warn('Failed to send DTMF digit:', err);
      }
    }
  };

  // Lock device and tear down WebRTC instance
  const lockDevice = useCallback(() => {
    handleCallEnd();
    if (deviceRef.current) {
      try {
        deviceRef.current.destroy();
      } catch (_) {}
      deviceRef.current = null;
    }
    setDevice(null);
    setDeviceStatus('locked');
    setErrorMessage('Passcode required to unlock softphone');
  }, [handleCallEnd]);

  // Trigger simulated incoming call (for testing)
  const triggerSimulatedIncoming = (callerNumber = '+1 (555) 382-9011') => {
    startRinging();
    setIncomingCall({
      isSimulated: true,
      parameters: {
        From: callerNumber,
        CallSid: 'CA_SIM_' + Math.random().toString(36).substring(7),
      },
      accept: () => acceptIncoming(),
      reject: () => rejectIncoming(),
    });
    setActiveCallInfo({
      to: identity,
      from: callerNumber,
      direction: 'inbound',
      timestamp: new Date().toISOString(),
    });
  };

  return {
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
  };
}
