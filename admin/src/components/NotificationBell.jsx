import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import client from '../api/client';
import useSocket from '../hooks/useSocket';
import { useLanguage } from '../context/LanguageContext';

export default function NotificationBell({ lightTheme = false }) {
  const navigate = useNavigate();
  const { t, locale } = useLanguage();
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const wrapRef = useRef(null);

  const fetchNotifications = useCallback(async () => {
    try {
      setLoading(true);
      setError(false);
      const res = await client.get('/notifications');
      setNotifications(res.data?.notifications || []);
      setUnreadCount(res.data?.unreadCount || 0);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchNotifications();
  }, [fetchNotifications]);

  useEffect(() => {
    const handleOutside = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useSocket(
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    () => { void fetchNotifications(); }
  );

  const handleOpenItem = async (item) => {
    if (!item.read) {
      try {
        const res = await client.patch(`/notifications/${item._id}/read`);
        setUnreadCount(res.data?.unreadCount ?? Math.max(0, unreadCount - 1));
        setNotifications((prev) =>
          prev.map((n) => (n._id === item._id ? { ...n, read: true } : n))
        );
      } catch {
        // continue navigation
      }
    }
    setOpen(false);
    if (item.link) {
      navigate(item.link);
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await client.patch('/notifications/read-all');
      setUnreadCount(0);
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    } catch {
      // ignore
    }
  };

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) fetchNotifications();
        }}
        aria-label={t('notifications.title')}
        aria-expanded={open}
        className={`relative p-2 rounded-lg transition cursor-pointer ${
          lightTheme
            ? 'civic-icon-button'
            : 'bg-white/10 hover:bg-white/20 text-white'
        }`}
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-amber-400 text-[#0B1F3A] text-[9px] font-black flex items-center justify-center">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="atlas-notification-panel civic-enter-opacity fixed inset-x-3 top-16 z-50 overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl sm:absolute sm:inset-x-auto sm:top-auto sm:right-0 sm:mt-2 sm:w-96">
          {error && <p role="alert" className="p-3 text-sm text-red-800">{t('notifications.error')} <button type="button" onClick={fetchNotifications} className="font-bold underline">{t('myReports.retry')}</button></p>}
          <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between bg-slate-50">
            <div>
              <h3 className="text-sm font-extrabold text-[#0B1F3A]">{t('notifications.title')}</h3>
              <p className="text-xs text-slate-500">
                {unreadCount > 0 ? t('notifications.unread', { count: unreadCount }) : t('notifications.caughtUp')}
              </p>
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0F766E] hover:underline cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span>{t('notifications.markAll')}</span>
              </button>
            )}
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
            {loading && notifications.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">{t('notifications.loading')}</div>
            ) : notifications.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                {t('notifications.empty')}
              </div>
            ) : (
              notifications.map((n) => (
                <button
                  key={n._id}
                  type="button"
                  onClick={() => handleOpenItem(n)}
                  className={`w-full text-left px-4 py-3 hover:bg-slate-50 transition cursor-pointer ${
                    !n.read ? 'bg-teal-50/40' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs font-bold text-[#0B1F3A]">{n.title}</p>
                    {!n.read && (
                      <span className="w-2 h-2 rounded-full bg-[#0F766E] shrink-0 mt-1" />
                    )}
                  </div>
                  <p className="text-[11px] text-slate-600 mt-0.5 line-clamp-2">{n.message}</p>
                  <p className="text-[10px] text-slate-400 mt-1">
                    {new Date(n.createdAt).toLocaleString(locale)}
                  </p>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
