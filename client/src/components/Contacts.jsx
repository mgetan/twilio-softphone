import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Users, Phone, Plus, Search, Trash2, Pencil, X, ChevronDown } from 'lucide-react';

const DEFAULT_CONTACTS = [
  { id: '1', name: 'Twilio Voice Echo Test', number: '+18005550199', category: 'Testing', initials: 'ET' },
  { id: '2', name: 'Customer Support Desk', number: 'support-agent', category: 'Internal Client', initials: 'CS' },
  { id: '3', name: 'Sales Hot Line', number: '+18885550123', category: 'PSTN', initials: 'SH' },
  { id: '4', name: 'Agent Alice', number: 'alice', category: 'Internal Client', initials: 'AA' },
  { id: '5', name: 'Agent Bob', number: 'bob', category: 'Internal Client', initials: 'AB' },
];

export function Contacts({ onSelectContact }) {
  const [contacts, setContacts] = useState(() => {
    try {
      const saved = localStorage.getItem('twilio_contacts');
      return saved ? JSON.parse(saved) : DEFAULT_CONTACTS;
    } catch {
      return DEFAULT_CONTACTS;
    }
  });

  const [searchTerm, setSearchTerm] = useState('');
  const [visibleCount, setVisibleCount] = useState(20);
  const [selectedIndex, setSelectedIndex] = useState(-1);

  const [showAddModal, setShowAddModal] = useState(false);
  const [editingContact, setEditingContact] = useState(null);
  const [newName, setNewName] = useState('');
  const [newNumber, setNewNumber] = useState('');
  const [newCategory, setNewCategory] = useState('PSTN');

  const searchInputRef = useRef(null);
  const sentinelRef = useRef(null);
  const contactRefs = useRef([]);

  const filteredContacts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.number.toLowerCase().includes(q) ||
        (c.category && c.category.toLowerCase().includes(q))
    );
  }, [contacts, searchTerm]);

  const visibleContacts = useMemo(() => {
    return filteredContacts.slice(0, visibleCount);
  }, [filteredContacts, visibleCount]);

  const hasMore = filteredContacts.length > visibleCount;

  // Scroll active item into view
  useEffect(() => {
    if (selectedIndex >= 0 && contactRefs.current[selectedIndex]) {
      contactRefs.current[selectedIndex].scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
      });
    }
  }, [selectedIndex]);

  // Keyboard navigation (ArrowDown, ArrowUp, Enter to dial)
  useEffect(() => {
    const handleKeyDown = (e) => {
      const activeEl = document.activeElement;
      const isInput = activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA');

      if (isInput) {
        if (activeEl === searchInputRef.current) {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (visibleContacts.length > 0) {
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
          if (prev < visibleContacts.length - 1) {
            return prev + 1;
          }
          if (hasMore) {
            setVisibleCount((c) => c + 20);
            return prev + 1;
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
        if (selectedIndex >= 0 && selectedIndex < visibleContacts.length) {
          e.preventDefault();
          const target = visibleContacts[selectedIndex];
          if (target && onSelectContact) {
            onSelectContact(target.number);
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [visibleContacts, selectedIndex, hasMore, onSelectContact]);

  // Infinite scroll observer for incremental batch rendering
  useEffect(() => {
    if (!sentinelRef.current || !hasMore) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          setVisibleCount((prev) => prev + 20);
        }
      },
      { rootMargin: '200px' }
    );

    observer.observe(sentinelRef.current);
    return () => observer.disconnect();
  }, [hasMore]);

  const handleOpenAdd = () => {
    setEditingContact(null);
    setNewName('');
    setNewNumber('');
    setNewCategory('PSTN');
    setShowAddModal(true);
  };

  const handleStartEdit = (contact, e) => {
    e.stopPropagation();
    setEditingContact(contact);
    setNewName(contact.name);
    setNewNumber(contact.number);
    setNewCategory(contact.category || 'PSTN');
    setShowAddModal(true);
  };

  const handleDeleteContact = (id, e) => {
    e.stopPropagation();
    const updated = contacts.filter((c) => c.id !== id);
    setContacts(updated);
    try {
      localStorage.setItem('twilio_contacts', JSON.stringify(updated));
    } catch (_) {}
  };

  const handleSaveContact = (e) => {
    e.preventDefault();
    if (!newName.trim() || !newNumber.trim()) return;

    const initials = newName
      .trim()
      .split(' ')
      .map((w) => w[0])
      .slice(0, 2)
      .join('')
      .toUpperCase();

    let updated;
    if (editingContact) {
      updated = contacts.map((c) =>
        c.id === editingContact.id
          ? {
              ...c,
              name: newName.trim(),
              number: newNumber.trim(),
              category: newCategory,
              initials: initials || '?',
            }
          : c
      );
    } else {
      const newContact = {
        id: Date.now().toString(),
        name: newName.trim(),
        number: newNumber.trim(),
        category: newCategory,
        initials: initials || '?',
      };
      updated = [newContact, ...contacts];
    }

    setContacts(updated);
    try {
      localStorage.setItem('twilio_contacts', JSON.stringify(updated));
    } catch (_) {}

    setNewName('');
    setNewNumber('');
    setNewCategory('PSTN');
    setEditingContact(null);
    setShowAddModal(false);
  };

  return (
    <div
      className="glass-panel"
      style={{
        width: '100%',
        maxWidth: '480px',
        padding: '24px',
        margin: '0 auto',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: '16px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Users size={18} color="var(--accent-cyan)" />
          <h3 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Contacts & Speed Dial</h3>
        </div>

        <button
          onClick={handleOpenAdd}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            fontSize: '0.8rem',
            fontWeight: 600,
            color: '#fff',
            background: 'var(--accent-indigo)',
            padding: '6px 12px',
            borderRadius: 'var(--radius-full)',
          }}
        >
          <Plus size={15} /> Add
        </button>
      </div>

      {/* Search Input */}
      <div
        style={{
          position: 'relative',
          marginBottom: '16px',
        }}
      >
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
          value={searchTerm}
          onChange={(e) => {
            setSearchTerm(e.target.value);
            setVisibleCount(20);
            setSelectedIndex(-1);
          }}
          placeholder="Search name or number... (Enter to dial)"
          style={{
            width: '100%',
            padding: '10px 34px 10px 36px',
            borderRadius: 'var(--radius-md)',
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-color)',
            color: 'var(--text-primary)',
            fontSize: '0.85rem',
            outline: 'none',
          }}
        />
        {searchTerm && (
          <button
            onClick={() => {
              setSearchTerm('');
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

      {/* Empty State */}
      {filteredContacts.length === 0 && (
        <div style={{ textAlign: 'center', padding: '36px 16px', color: 'var(--text-muted)' }}>
          <p style={{ fontWeight: 600, fontSize: '0.9rem' }}>No contacts found</p>
          <p style={{ fontSize: '0.78rem', marginTop: '4px' }}>
            Try a different search or click Add to save a new contact.
          </p>
        </div>
      )}

      {/* Contacts List */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        {visibleContacts.map((contact, idx) => {
          const isSelected = idx === selectedIndex;

          return (
            <div
              key={contact.id}
              ref={(el) => {
                contactRefs.current[idx] = el;
              }}
              onClick={() => setSelectedIndex(idx)}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '10px 14px',
                borderRadius: 'var(--radius-md)',
                background: isSelected ? 'rgba(99, 102, 241, 0.12)' : 'var(--bg-surface)',
                border: isSelected ? '1px solid var(--accent-indigo)' : '1px solid var(--border-color)',
                outline: isSelected ? '1px solid var(--accent-indigo)' : 'none',
                gap: '8px',
                cursor: 'pointer',
                transition: 'border-color 0.15s ease, background 0.15s ease',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0, flex: 1 }}>
                <div
                  style={{
                    width: '38px',
                    height: '38px',
                    borderRadius: '50%',
                    background: 'linear-gradient(135deg, #6366f1, #06b6d4)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: 700,
                    fontSize: '0.85rem',
                    color: '#fff',
                    flexShrink: 0,
                  }}
                >
                  {contact.initials}
                </div>

                <div style={{ minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: '0.92rem',
                      fontWeight: 600,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {contact.name}
                  </div>
                  <div
                    style={{
                      fontSize: '0.75rem',
                      color: 'var(--text-muted)',
                      fontFamily: "'JetBrains Mono', monospace",
                      marginTop: '2px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <span>{contact.number}</span>
                    <span
                      style={{
                        fontSize: '0.65rem',
                        padding: '1px 6px',
                        borderRadius: '4px',
                        background: 'rgba(255,255,255,0.06)',
                        color: '#cbd5e1',
                      }}
                    >
                      {contact.category}
                    </span>
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                <button
                  onClick={(e) => handleStartEdit(contact, e)}
                  title="Edit contact"
                  style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '50%',
                    background: 'rgba(255, 255, 255, 0.05)',
                    border: '1px solid var(--border-color)',
                    color: 'var(--text-secondary)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                  }}
                >
                  <Pencil size={13} />
                </button>

                <button
                  onClick={(e) => handleDeleteContact(contact.id, e)}
                  title="Delete contact"
                  style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '50%',
                    background: 'rgba(239, 68, 68, 0.12)',
                    border: '1px solid rgba(239, 68, 68, 0.25)',
                    color: '#ef4444',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                  }}
                >
                  <Trash2 size={13} />
                </button>

                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectContact(contact.number);
                  }}
                  title={`Call ${contact.name} (or press Enter)`}
                  style={{
                    width: '36px',
                    height: '36px',
                    borderRadius: '50%',
                    background: 'rgba(16, 185, 129, 0.15)',
                    border: '1px solid rgba(16, 185, 129, 0.3)',
                    color: '#10b981',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                  }}
                >
                  <Phone size={15} fill="currentColor" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Sentinel Element for Incremental Batching */}
      <div ref={sentinelRef} style={{ height: '4px', margin: '8px 0' }} />

      {/* Load More Button */}
      {hasMore && (
        <div style={{ textAlign: 'center', marginTop: '14px' }}>
          <button
            onClick={() => setVisibleCount((c) => c + 20)}
            style={{
              padding: '7px 16px',
              borderRadius: 'var(--radius-full)',
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-color)',
              color: 'var(--text-secondary)',
              fontSize: '0.8rem',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <ChevronDown size={14} />
            <span>Load More ({filteredContacts.length - visibleCount} remaining)</span>
          </button>
        </div>
      )}

      {/* Add / Edit Contact Modal */}
      {showAddModal && (
        <div className="incoming-overlay">
          <div
            className="incoming-card"
            style={{ textAlign: 'left', maxWidth: '380px', padding: '24px' }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: '16px',
              }}
            >
              <h3 style={{ fontSize: '1.1rem', fontWeight: 700 }}>
                {editingContact ? 'Edit Contact' : 'Add New Contact'}
              </h3>
              <button
                onClick={() => {
                  setShowAddModal(false);
                  setEditingContact(null);
                }}
                style={{ color: 'var(--text-muted)' }}
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSaveContact} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <label style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>
                  Contact Name
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Sales Dept / John Doe"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-color)',
                    color: '#fff',
                  }}
                />
              </div>

              <div>
                <label style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>
                  Phone Number or Client ID
                </label>
                <input
                  type="text"
                  required
                  placeholder="+15551234567 or client identity"
                  value={newNumber}
                  onChange={(e) => setNewNumber(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-color)',
                    color: '#fff',
                    fontFamily: "'JetBrains Mono', monospace",
                  }}
                />
              </div>

              <div>
                <label style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>
                  Category
                </label>
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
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
                  <option value="PSTN">PSTN</option>
                  <option value="Internal Client">Internal Client</option>
                  <option value="Testing">Testing</option>
                </select>
              </div>

              <div style={{ display: 'flex', gap: '10px', marginTop: '12px' }}>
                <button
                  type="button"
                  onClick={() => {
                    setShowAddModal(false);
                    setEditingContact(null);
                  }}
                  style={{
                    flex: 1,
                    padding: '10px',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--bg-surface)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  style={{
                    flex: 1,
                    padding: '10px',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--accent-indigo)',
                    color: '#fff',
                    fontWeight: 600,
                  }}
                >
                  {editingContact ? 'Update Contact' : 'Save Contact'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
