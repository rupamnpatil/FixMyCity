import { useEffect, useRef } from 'react';
import { connectSocket } from '../services/socket';
import { useAuth } from '../context/AuthContext';

export default function useSocket(
  onReportNew,
  onReportUpdated,
  onReportDeleted,
  onAnnouncementNew,
  onAnnouncementDeleted,
  onConnectionChange,
  onReportUpvote,
  onNotificationNew
) {
  const socketRef = useRef(null);
  const { sessionToken } = useAuth();
  const callbacksRef = useRef({
    onReportNew,
    onReportUpdated,
    onReportDeleted,
    onAnnouncementNew,
    onAnnouncementDeleted,
    onConnectionChange,
    onReportUpvote,
    onNotificationNew,
  });

  useEffect(() => {
    callbacksRef.current = {
      onReportNew,
      onReportUpdated,
      onReportDeleted,
      onAnnouncementNew,
      onAnnouncementDeleted,
      onConnectionChange,
      onReportUpvote,
      onNotificationNew,
    };
  });

  useEffect(() => {
    const token = sessionToken;
    if (!token) {
      callbacksRef.current.onConnectionChange?.(false);
      return undefined;
    }

    const socket = connectSocket(token);

    socketRef.current = socket;

    socket.on('connect', () => {
      callbacksRef.current.onConnectionChange?.(true);
    });
    socket.on('disconnect', () => {
      callbacksRef.current.onConnectionChange?.(false);
    });
    socket.on('connect_error', () => {
      callbacksRef.current.onConnectionChange?.(false);
    });

    socket.on('report:new', (report) => callbacksRef.current.onReportNew?.(report));
    socket.on('report:updated', (report) => callbacksRef.current.onReportUpdated?.(report));
    socket.on('report:deleted', (data) => callbacksRef.current.onReportDeleted?.(data));
    socket.on('report:upvote', (data) => callbacksRef.current.onReportUpvote?.(data));
    socket.on('announcement:new', (data) => callbacksRef.current.onAnnouncementNew?.(data));
    socket.on('announcement:deleted', (data) =>
      callbacksRef.current.onAnnouncementDeleted?.(data)
    );
    socket.on('notification:new', (data) => callbacksRef.current.onNotificationNew?.(data));

    return () => {
      callbacksRef.current.onConnectionChange?.(false);
      socket.disconnect();
    };
  }, [sessionToken]);

  return socketRef.current;
}
