import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Voicemail,
  RefreshCw,
  Clock,
  AlertCircle,
  Download,
  Phone,
  FlaskConical,
  Trash2,
  Search,
  X,
  ChevronDown,
} from 'lucide-react';

export function VoicemailList({
  onSelectNumber,
  onVoicemailCountChange,
  isSimulatedMode = false,
}) {
  const [recordings, setRecordings] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [nextPageToken, setNextPageToken] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState(null);
  const [deletingSid, setDeletingSid] = useState(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(-1);

  const searchInputRef = useRef(null);
  const sentinelRef = useRef(null);
  const cardRefs = useRef([]);
  const audioRefs = useRef({});

  const nextPageTokenRef = useRef(null);
  nextPageTokenRef.current = nextPageToken;
  const loadingMoreRef = useRef(false);
  loadingMoreRef.current = loadingMore;

  const fetchRecordings = useCallback(
    async (isNextPage = false) => {
      if (isSimulatedMode) {
        setRecordings([]);
        setLoading(false);
        setHasMore(false);
        setNextPageToken(null);
        return;
      }

      const currentToken = nextPageTokenRef.current;
      if (isNextPage) {
        if (!currentToken || loadingMoreRef.current) return;
        setLoadingMore(true);
      } else {
        setLoading(true);
        setError(null);
      }

      try {
        let url = '/api/recordings?pageSize=20';
        if (isNextPage && currentToken) {
          url += `&pageToken=${encodeURIComponent(currentToken)}`;
        }

        const res = await fetch(url, {
          credentials: 'include',
        });
        const data = await res.json();

        if (!res.ok) {
          throw new Error(data.error || 'Failed to fetch voicemails from server');
        }

        const list = data.recordings || [];
        if (isNextPage) {
          setRecordings((prev) => [...prev, ...list]);
        } else {
          setRecordings(list);
          if (onVoicemailCountChange) {
            onVoicemailCountChange(list.length);
          }
        }
        setNextPageToken(data.nextPageToken || null);
        setHasMore(Boolean(data.hasMore));
      } catch (err) {
        console.warn('[Voicemail fetch warning]:', err.message);
        if (!isNextPage) {
          setError(err.message);
        }
      } finally {
        if (isNextPage) {
          setLoadingMore(false);
        } else {
          setLoading(false);
        }
      }
    },
    [isSimulatedMode, onVoicemailCountChange]
  );

  useEffect(() => {
    fetchRecordings(false);
  }, [fetchRecordings]);

  // Delete recording handler
  const handleDeleteRecording = async (sid, e) => {
    if (e) e.stopPropagation();
    if (!sid || deletingSid) return;

    if (!window.confirm('Are you sure you want to delete this voicemail recording? This cannot be undone.')) {
      return;
    }

    setDeletingSid(sid);
    try {
      const res = await fetch(`/api/recordings?sid=${encodeURIComponent(sid)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(data.error || 'Failed to delete recording');
      }

      setRecordings((prev) => {
        const updated = prev.filter((r) => r.sid !== sid);
        if (onVoicemailCountChange) {
          onVoicemailCountChange(updated.length);
        }
        return updated;
      });
    } catch (err) {
      alert(`Delete failed: ${err.message}`);
    } finally {
      setDeletingSid(null);
    }
  };

  const formatTime = (isoString) => {
    if (!isoString) return 'Recent';
    try {
      const date = new Date(isoString);
      return (
        date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) +
        ' · ' +
        date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })
      );
    } catch {
      return isoString;
    }
  };

  const formatDuration = (sec) => {
    const s = parseInt(sec, 10) || 0;
    if (s <= 0) return '< 1s';
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return m > 0 ? `${m}m ${rem}s` : `${rem}s`;
  };

  const getAudioUrl = (rec) => {
    return rec.audioUrl || `/api/recording-audio?sid=${rec.sid}`;
  };

  // Filtered recordings based on search
  const filteredRecordings = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return recordings;

    return recordings.filter((r) => {
      const caller = (r.from || '').toLowerCase();
      const sid = (r.sid || '').toLowerCase();
      const callSid = (r.callSid || '').toLowerCase();
      return caller.includes(query) || sid.includes(query) || callSid.includes(query);
    });
  }, [recordings, searchQuery]);

  // Keep cardRefs synced
  useEffect(() => {
    cardRefs.current = cardRefs.current.slice(0, filteredRecordings.length);
  }, [filteredRecordings]);

  // Scroll active item into view
  useEffect(() => {
    if (selectedIndex >= 0 && cardRefs.current[selectedIndex]) {
      cardRefs.current[selectedIndex].scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
      });
    }
  }, [selectedIndex]);

  // Keyboard navigation listener (ArrowDown, ArrowUp, Enter to toggle audio)
  useEffect(() => {
    const handleKeyDown = (e) => {
      const activeEl = document.activeElement;
      const isInput = activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA');

      if (isInput) {
        if (activeEl === searchInputRef.current) {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (filteredRecordings.length > 0) {
              setSelectedIndex(0);
              searchInputRef.current?.blur();
            }
          }
        }
        return;
      }

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((prev) => {
          if (prev < filteredRecordings.length - 1) {
            return prev + 1;
          }
          if (hasMore && !loadingMore && !loading) {
            fetchRecordings(true);
          }
          return prev;
        });
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((prev) => {
          if (prev > 0) {
            return prev - 1;
          }
          if (prev === 0) {
            searchInputRef.current?.focus();
            return -1;
          }
          return prev;
        });
      } else if (e.key === 'Enter') {
        if (selectedIndex >= 0 && selectedIndex < filteredRecordings.length) {
          e.preventDefault();
          const targetRec = filteredRecordings[selectedIndex];
          const audioEl = audioRefs.current[targetRec.sid];
          if (audioEl) {
            if (audioEl.paused) {
              audioEl.play().catch(() => {});
            } else {
              audioEl.pause();
            }
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [filteredRecordings, selectedIndex, hasMore, loadingMore, loading, fetchRecordings]);

  // Infinite scroll observer
  useEffect(() => {
    if (!sentinelRef.current || !hasMore || loadingMore || loading) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          fetchRecordings(true);
        }
      },
      { rootMargin: '200px' }
    );

    observer.observe(sentinelRef.current);
    return () => observer.disconnect();
  }, [hasMore, loadingMore, loading, fetchRecordings]);

  return (
    <div
      className="glass-panel"
      style={{
        width: '100%',
        maxWidth: '540px',
        padding: '24px',
        margin: '0 auto',
      }}
    >
      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: '16px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div
            style={{
              width: '36px',
              height: '36px',
              borderRadius: '10px',
              background: 'rgba(244, 63, 94, 0.15)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#f43f5e',
            }}
          >
            <Voicemail size={20} />
          </div>
          <div>
            <h3 style={{ fontSize: '1.1rem', fontWeight: 700, margin: 0 }}>
              Voicemail Inbox
            </h3>
            <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: 0 }}>
              {isSimulatedMode
                ? 'Simulation Mode active'
                : `${filteredRecordings.length} of ${recordings.length} ${recordings.length === 1 ? 'recording' : 'recordings'}`}
            </p>
          </div>
        </div>

        {!isSimulatedMode && (
          <button
            onClick={() => fetchRecordings(false)}
            disabled={loading || loadingMore}
            title="Refresh voicemails"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              fontSize: '0.8rem',
              fontWeight: 600,
              color: 'var(--text-secondary)',
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-color)',
              borderRadius: 'var(--radius-full)',
              padding: '6px 14px',
              cursor: loading ? 'not-allowed' : 'pointer',
            }}
          >
            <RefreshCw
              size={14}
              style={{
                animation: loading ? 'spin 1s linear infinite' : 'none',
              }}
            />
            {loading ? 'Refreshing...' : 'Refresh'}
          </button>
        )}
      </div>

      {/* Simulation Mode Notice */}
      {isSimulatedMode && (
        <div
          style={{
            padding: '16px',
            borderRadius: 'var(--radius-md)',
            background: 'rgba(139, 92, 246, 0.12)',
            border: '1px solid rgba(139, 92, 246, 0.3)',
            color: '#c084fc',
            fontSize: '0.82rem',
            marginBottom: '16px',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
          }}
        >
          <FlaskConical size={18} style={{ flexShrink: 0 }} />
          <div>
            <span style={{ fontWeight: 600, display: 'block' }}>Simulation Mode Active</span>
            <span style={{ color: 'var(--text-muted)', fontSize: '0.76rem' }}>
              Voicemail recordings are stored in Twilio Cloud. Switch to real Twilio mode to listen to caller audio.
            </span>
          </div>
        </div>
      )}

      {/* Search Input */}
      {!isSimulatedMode && (
        <div style={{ position: 'relative', marginBottom: '16px' }}>
          <Search
            size={16}
            style={{
              position: 'absolute',
              left: '12px',
              top: '50%',
              transform: 'translateY(-50%)',
              color: 'var(--text-muted)',
            }}
          />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setSelectedIndex(-1);
            }}
            placeholder="Search by caller or SID... (Enter plays/pauses)"
            style={{
              width: '100%',
              padding: '9px 34px 9px 36px',
              borderRadius: 'var(--radius-md)',
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-color)',
              color: 'var(--text-primary)',
              fontSize: '0.84rem',
              outline: 'none',
            }}
          />
          {searchQuery && (
            <button
              onClick={() => {
                setSearchQuery('');
                setSelectedIndex(-1);
                searchInputRef.current?.focus();
              }}
              style={{
                position: 'absolute',
                right: '10px',
                top: '50%',
                transform: 'translateY(-50%)',
                background: 'transparent',
                border: 'none',
                color: 'var(--text-muted)',
                cursor: 'pointer',
                padding: '2px',
              }}
            >
              <X size={15} />
            </button>
          )}
        </div>
      )}

      {/* Error Banner */}
      {!isSimulatedMode && error && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: 'var(--radius-md)',
            background: 'rgba(239, 68, 68, 0.12)',
            border: '1px solid rgba(239, 68, 68, 0.3)',
            color: '#f87171',
            fontSize: '0.82rem',
            marginBottom: '16px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <AlertCircle size={16} style={{ flexShrink: 0 }} />
          <span>{error}</span>
        </div>
      )}

      {/* Empty State */}
      {!isSimulatedMode && !loading && filteredRecordings.length === 0 && !error && (
        <div
          style={{
            textAlign: 'center',
            padding: '44px 16px',
            color: 'var(--text-muted)',
          }}
        >
          <Voicemail size={40} style={{ margin: '0 auto 12px auto', opacity: 0.3 }} />
          <p style={{ fontWeight: 600, fontSize: '0.95rem' }}>
            {recordings.length === 0 ? 'No voicemails found' : 'No matching voicemails'}
          </p>
          <p style={{ fontSize: '0.8rem', marginTop: '4px' }}>
            {recordings.length === 0
              ? 'Unanswered calls leaving a message will appear here with live playback.'
              : 'Try searching with a different caller number or clearing the search.'}
          </p>
        </div>
      )}

      {/* Voicemails List */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {filteredRecordings.map((rec, idx) => {
          const audioSrc = getAudioUrl(rec);
          const callerId = rec.from || 'Voicemail Message';
          const canCallBack = rec.from && Boolean(onSelectNumber);
          const isSelected = idx === selectedIndex;
          const isDeleting = deletingSid === rec.sid;

          return (
            <div
              key={rec.sid}
              ref={(el) => {
                cardRefs.current[idx] = el;
              }}
              onClick={() => setSelectedIndex(idx)}
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
                padding: '14px 16px',
                borderRadius: 'var(--radius-md)',
                background: isSelected
                  ? 'rgba(99, 102, 241, 0.12)'
                  : 'var(--bg-surface)',
                border: isSelected
                  ? '1px solid var(--accent-indigo)'
                  : '1px solid var(--border-color)',
                outline: isSelected ? '1px solid var(--accent-indigo)' : 'none',
                transition: 'border-color 0.2s ease, background 0.2s ease',
                cursor: 'pointer',
              }}
            >
              {/* Top metadata row */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                  <div
                    style={{
                      width: '32px',
                      height: '32px',
                      borderRadius: '8px',
                      background: 'rgba(99, 102, 241, 0.15)',
                      color: '#818cf8',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <Voicemail size={16} />
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: '0.92rem',
                        fontWeight: 700,
                        fontFamily: rec.from ? "'JetBrains Mono', monospace" : 'inherit',
                        color: 'var(--text-primary)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {callerId}
                    </div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                      {formatTime(rec.dateCreated)} · {rec.sid.substring(0, 14)}...
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                  {canCallBack && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectNumber(rec.from);
                      }}
                      title={`Call back ${rec.from}`}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '5px',
                        padding: '4px 10px',
                        borderRadius: 'var(--radius-full)',
                        background: 'rgba(16, 185, 129, 0.15)',
                        border: '1px solid rgba(16, 185, 129, 0.3)',
                        color: '#10b981',
                        fontSize: '0.75rem',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      <Phone size={13} fill="currentColor" /> Call Back
                    </button>
                  )}

                  {/* Duration badge */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                      fontSize: '0.75rem',
                      fontWeight: 700,
                      padding: '3px 8px',
                      borderRadius: 'var(--radius-full)',
                      background: 'rgba(255, 255, 255, 0.08)',
                      color: '#e2e8f0',
                    }}
                  >
                    <Clock size={12} />
                    {formatDuration(rec.duration)}
                  </div>

                  {/* Delete Button */}
                  <button
                    onClick={(e) => handleDeleteRecording(rec.sid, e)}
                    disabled={isDeleting}
                    title="Delete voicemail recording"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      width: '28px',
                      height: '28px',
                      borderRadius: 'var(--radius-sm)',
                      background: 'rgba(239, 68, 68, 0.12)',
                      border: '1px solid rgba(239, 68, 68, 0.25)',
                      color: '#ef4444',
                      cursor: isDeleting ? 'not-allowed' : 'pointer',
                    }}
                  >
                    {isDeleting ? (
                      <RefreshCw size={13} style={{ animation: 'spin 1s linear infinite' }} />
                    ) : (
                      <Trash2 size={13} />
                    )}
                  </button>
                </div>
              </div>

              {/* Native In-App Audio Player */}
              <div
                style={{
                  background: 'rgba(0, 0, 0, 0.25)',
                  padding: '8px',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid rgba(255, 255, 255, 0.05)',
                }}
              >
                <audio
                  ref={(el) => {
                    audioRefs.current[rec.sid] = el;
                  }}
                  controls
                  preload="none"
                  src={audioSrc}
                  style={{
                    width: '100%',
                    height: '36px',
                    outline: 'none',
                  }}
                />
              </div>

              {/* Bottom footer: Call SID link & Direct MP3 */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  fontSize: '0.72rem',
                  color: 'var(--text-muted)',
                  paddingTop: '2px',
                }}
              >
                <span>Call SID: {rec.callSid ? `${rec.callSid.substring(0, 14)}...` : 'N/A'}</span>
                <a
                  href={audioSrc}
                  target="_blank"
                  rel="noopener noreferrer"
                  download={`voicemail-${rec.sid}.mp3`}
                  title="Download MP3"
                  onClick={(e) => e.stopPropagation()}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    color: 'var(--accent-indigo)',
                    textDecoration: 'none',
                    fontWeight: 600,
                  }}
                >
                  <Download size={12} /> Download MP3
                </a>
              </div>
            </div>
          );
        })}
      </div>

      {/* Sentinel Element for Infinite Scroll */}
      <div ref={sentinelRef} style={{ height: '4px', margin: '8px 0' }} />

      {/* Load More Button & Spinner */}
      {hasMore && (
        <div style={{ textAlign: 'center', marginTop: '16px' }}>
          <button
            onClick={() => fetchRecordings(true)}
            disabled={loadingMore || loading}
            style={{
              padding: '8px 18px',
              borderRadius: 'var(--radius-full)',
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-color)',
              color: 'var(--text-secondary)',
              fontSize: '0.8rem',
              fontWeight: 600,
              cursor: loadingMore ? 'not-allowed' : 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            {loadingMore ? (
              <>
                <RefreshCw size={14} style={{ animation: 'spin 1s linear infinite' }} />
                <span>Loading more voicemails...</span>
              </>
            ) : (
              <>
                <ChevronDown size={14} />
                <span>Load More Voicemails</span>
              </>
            )}
          </button>
        </div>
      )}
    </div>
  );
}
