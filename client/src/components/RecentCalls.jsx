import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  PhoneIncoming,
  PhoneOutgoing,
  PhoneMissed,
  Phone,
  Trash2,
  Clock,
  RefreshCw,
  AlertCircle,
  Search,
  X,
  ChevronDown,
} from 'lucide-react';

const MISSED_SET = new Set(['missed', 'declined', 'no-answer', 'busy', 'failed', 'canceled']);

export function RecentCalls({
  calls = [],
  onSelectNumber,
  onClearHistory,
  onRefresh,
  onLoadMore = null,
  hasMore = false,
  loadingMore = false,
  loading = false,
  error = null,
  hasLocalCalls = false,
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState('all'); // 'all' | 'missed' | 'inbound' | 'outbound'
  const [selectedIndex, setSelectedIndex] = useState(-1);

  const searchInputRef = useRef(null);
  const sentinelRef = useRef(null);
  const itemRefs = useRef([]);

  const formatTime = (isoString) => {
    if (!isoString) return 'Recent';
    try {
      const date = new Date(isoString);
      if (Number.isNaN(date.getTime())) return String(isoString);
      return (
        date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) +
        ' · ' +
        date.toLocaleDateString([], { month: 'short', day: 'numeric' })
      );
    } catch {
      return 'Recent';
    }
  };

  const formatDuration = (sec) => {
    const s = parseInt(sec, 10) || 0;
    if (s <= 0) return '0s';
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return m > 0 ? `${m}m ${rem}s` : `${rem}s`;
  };

  // Filtered and searched call items
  const filteredCalls = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    return calls.filter((call) => {
      const isOutbound = call.direction === 'outbound';
      const isInbound = call.direction === 'inbound';
      const statusLower = (call.status || 'completed').toLowerCase();
      const isMissed = MISSED_SET.has(statusLower);

      // Filter pill logic
      if (activeFilter === 'missed' && !isMissed) return false;
      if (activeFilter === 'inbound' && !isInbound) return false;
      if (activeFilter === 'outbound' && !isOutbound) return false;

      // Search query logic
      if (query) {
        const targetNum = (isOutbound ? call.to : call.from) || '';
        const sourceNum = (isOutbound ? call.from : call.to) || '';
        const matchNumber = targetNum.toLowerCase().includes(query) || sourceNum.toLowerCase().includes(query);
        const matchStatus = statusLower.includes(query);
        if (!matchNumber && !matchStatus) return false;
      }

      return true;
    });
  }, [calls, activeFilter, searchQuery]);

  // Keep itemRefs array size in sync
  useEffect(() => {
    itemRefs.current = itemRefs.current.slice(0, filteredCalls.length);
  }, [filteredCalls]);

  // Scroll active item into view
  useEffect(() => {
    if (selectedIndex >= 0 && itemRefs.current[selectedIndex]) {
      itemRefs.current[selectedIndex].scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
      });
    }
  }, [selectedIndex]);

  // Keyboard navigation listener (ArrowDown, ArrowUp, Enter)
  useEffect(() => {
    const handleKeyDown = (e) => {
      const activeEl = document.activeElement;
      const isInput = activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA');

      if (isInput) {
        if (activeEl === searchInputRef.current) {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (filteredCalls.length > 0) {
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
          if (prev < filteredCalls.length - 1) {
            return prev + 1;
          }
          if (hasMore && onLoadMore && !loadingMore && !loading) {
            onLoadMore();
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
        if (selectedIndex >= 0 && selectedIndex < filteredCalls.length) {
          e.preventDefault();
          const selectedCall = filteredCalls[selectedIndex];
          const isOutbound = selectedCall.direction === 'outbound';
          const extNum = isOutbound ? selectedCall.to : selectedCall.from;
          if (extNum && extNum !== 'Unknown' && extNum !== 'Incoming Caller' && onSelectNumber) {
            onSelectNumber(extNum);
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [filteredCalls, selectedIndex, hasMore, onLoadMore, loadingMore, loading, onSelectNumber]);

  // Infinite scroll with IntersectionObserver
  useEffect(() => {
    if (!sentinelRef.current || !hasMore || !onLoadMore || loadingMore || loading) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          onLoadMore();
        }
      },
      { rootMargin: '200px' }
    );

    observer.observe(sentinelRef.current);
    return () => observer.disconnect();
  }, [hasMore, onLoadMore, loadingMore, loading]);

  const filterTabs = [
    { id: 'all', label: 'All' },
    { id: 'missed', label: 'Missed' },
    { id: 'inbound', label: 'Inbound' },
    { id: 'outbound', label: 'Outbound' },
  ];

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
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div
            style={{
              width: '36px',
              height: '36px',
              borderRadius: '10px',
              background: 'rgba(6, 182, 212, 0.15)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--accent-cyan)',
            }}
          >
            <Clock size={20} />
          </div>
          <div>
            <h3 style={{ fontSize: '1.1rem', fontWeight: 700, margin: 0 }}>Call History</h3>
            <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: 0 }}>
              {filteredCalls.length} of {calls.length} {calls.length === 1 ? 'call' : 'calls'}
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          {onRefresh && (
            <button
              onClick={onRefresh}
              disabled={loading || loadingMore}
              title="Sync calls from Twilio"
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
              {loading ? 'Syncing...' : 'Refresh'}
            </button>
          )}

          {hasLocalCalls && onClearHistory && (
            <button
              onClick={onClearHistory}
              title="Clear local browser call history"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                fontSize: '0.78rem',
                color: 'var(--text-muted)',
                padding: '6px 10px',
                borderRadius: 'var(--radius-full)',
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-color)',
                cursor: 'pointer',
              }}
            >
              <Trash2 size={14} /> Clear Local
            </button>
          )}
        </div>
      </div>

      {/* Search Input Bar */}
      <div style={{ position: 'relative', marginBottom: '12px' }}>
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
          placeholder="Filter by phone number or status... (Press ↓ to select)"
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

      {/* Filter Pills */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
          marginBottom: '16px',
          overflowX: 'auto',
          paddingBottom: '2px',
        }}
      >
        {filterTabs.map((tab) => {
          const isActive = activeFilter === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => {
                setActiveFilter(tab.id);
                setSelectedIndex(-1);
              }}
              style={{
                padding: '4px 12px',
                borderRadius: 'var(--radius-full)',
                fontSize: '0.75rem',
                fontWeight: 600,
                border: isActive
                  ? '1px solid var(--accent-cyan)'
                  : '1px solid var(--border-color)',
                background: isActive
                  ? 'rgba(6, 182, 212, 0.15)'
                  : 'var(--bg-surface)',
                color: isActive ? 'var(--accent-cyan)' : 'var(--text-muted)',
                cursor: 'pointer',
                transition: 'all 0.15s ease',
                whiteSpace: 'nowrap',
              }}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Error Banner */}
      {error && (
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
      {!loading && filteredCalls.length === 0 && (
        <div
          style={{
            textAlign: 'center',
            padding: '44px 16px',
            color: 'var(--text-muted)',
          }}
        >
          <Clock size={36} style={{ margin: '0 auto 12px auto', opacity: 0.4 }} />
          <p style={{ fontWeight: 600, fontSize: '0.95rem' }}>
            {calls.length === 0 ? 'No recent calls yet' : 'No matching calls found'}
          </p>
          <p style={{ fontSize: '0.8rem', marginTop: '4px' }}>
            {calls.length === 0
              ? 'Outbound, incoming, and missed calls will appear here automatically.'
              : 'Try clearing your search query or selecting another filter pill.'}
          </p>
        </div>
      )}

      {/* Call Rows */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        {filteredCalls.map((call, idx) => {
          const isOutbound = call.direction === 'outbound';
          const externalNumber = isOutbound
            ? call.to || 'Unknown'
            : call.from || 'Unknown';
          const statusLower = (call.status || 'completed').toLowerCase();
          const isDeclined = statusLower === 'declined';
          const isMissed = MISSED_SET.has(statusLower);
          const isUnanswered = isMissed || isDeclined;
          const isSelected = idx === selectedIndex;

          const iconColor = isUnanswered ? '#f43f5e' : isOutbound ? '#60a5fa' : '#34d399';
          const iconBg = isUnanswered
            ? 'rgba(244, 63, 94, 0.15)'
            : isOutbound
              ? 'rgba(59, 130, 246, 0.15)'
              : 'rgba(16, 185, 129, 0.15)';

          const canDial =
            externalNumber &&
            externalNumber !== 'Unknown' &&
            externalNumber !== 'Incoming Caller';

          return (
            <div
              key={call.id || call.sid || idx}
              ref={(el) => {
                itemRefs.current[idx] = el;
              }}
              onClick={() => setSelectedIndex(idx)}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '12px 14px',
                borderRadius: 'var(--radius-md)',
                background: isSelected
                  ? 'rgba(6, 182, 212, 0.12)'
                  : 'var(--bg-surface)',
                border: isSelected
                  ? '1px solid var(--accent-cyan)'
                  : isUnanswered
                    ? '1px solid rgba(244, 63, 94, 0.25)'
                    : '1px solid var(--border-color)',
                outline: isSelected ? '1px solid var(--accent-cyan)' : 'none',
                transition: 'background 0.15s ease, border-color 0.15s ease',
                cursor: 'pointer',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                <div
                  style={{
                    width: '36px',
                    height: '36px',
                    borderRadius: '50%',
                    background: iconBg,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: iconColor,
                    flexShrink: 0,
                  }}
                >
                  {isUnanswered ? (
                    <PhoneMissed size={17} />
                  ) : isOutbound ? (
                    <PhoneOutgoing size={17} />
                  ) : (
                    <PhoneIncoming size={17} />
                  )}
                </div>

                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <span
                      style={{
                        fontSize: '0.95rem',
                        fontWeight: 600,
                        fontFamily: "'JetBrains Mono', monospace",
                        color: isUnanswered ? '#fda4af' : 'var(--text-primary)',
                      }}
                    >
                      {externalNumber}
                    </span>

                    {isUnanswered && (
                      <span
                        style={{
                          fontSize: '0.68rem',
                          fontWeight: 700,
                          textTransform: 'uppercase',
                          letterSpacing: '0.4px',
                          padding: '2px 7px',
                          borderRadius: 'var(--radius-full)',
                          background: 'rgba(244, 63, 94, 0.18)',
                          color: '#fb7185',
                          border: '1px solid rgba(244, 63, 94, 0.35)',
                        }}
                      >
                        {isDeclined ? 'Declined' : 'Missed'}
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                    {formatTime(call.timestamp)} · {formatDuration(call.duration)}
                  </div>
                </div>
              </div>

              <button
                onClick={(e) => {
                  e.stopPropagation();
                  if (canDial && onSelectNumber) {
                    onSelectNumber(externalNumber);
                  }
                }}
                disabled={!canDial}
                title={canDial ? `Dial ${externalNumber} (or press Enter)` : 'Number unavailable'}
                style={{
                  width: '36px',
                  height: '36px',
                  borderRadius: '50%',
                  background: canDial ? 'rgba(16, 185, 129, 0.15)' : 'rgba(255, 255, 255, 0.05)',
                  border: canDial
                    ? '1px solid rgba(16, 185, 129, 0.3)'
                    : '1px solid var(--border-color)',
                  color: canDial ? '#10b981' : 'var(--text-muted)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: canDial ? 'pointer' : 'not-allowed',
                  flexShrink: 0,
                }}
              >
                <Phone size={16} fill={canDial ? 'currentColor' : 'none'} />
              </button>
            </div>
          );
        })}
      </div>

      {/* Sentinel Element for Infinite Scroll */}
      <div ref={sentinelRef} style={{ height: '4px', margin: '8px 0' }} />

      {/* Load More Button & Spinner */}
      {hasMore && onLoadMore && (
        <div style={{ textAlign: 'center', marginTop: '16px' }}>
          <button
            onClick={onLoadMore}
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
                <span>Loading more calls...</span>
              </>
            ) : (
              <>
                <ChevronDown size={14} />
                <span>Load More Calls</span>
              </>
            )}
          </button>
        </div>
      )}
    </div>
  );
}
