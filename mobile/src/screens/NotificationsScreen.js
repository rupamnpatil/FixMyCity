import React, { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import client from '../api/client';
import { COLORS, SPACING } from '../utils/theme';

export default function NotificationsScreen({ navigation }) {
  const [notices, setNotices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const refresh = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      const { data } = await client.get('/notifications');
      setNotices(data.notifications || []);
    } catch { setError(true); }
    finally { setLoading(false); }
  }, []);
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));
  const open = async (item) => {
    if (!item.read) {
      try {
        await client.patch(`/notifications/${item._id}/read`);
        setNotices((previous) => previous.map((notice) => notice._id === item._id ? { ...notice, read: true } : notice));
      } catch { setError(true); }
    }
    if (item.link?.startsWith('/app/ticket/') && item.reportId) navigation.navigate('ReportDetail', { id: item.reportId });
  };
  return <FlatList
    style={{ backgroundColor: COLORS.bg }} contentContainerStyle={{ padding: SPACING.lg, gap: SPACING.md }}
    data={notices} keyExtractor={(item) => item._id} refreshing={loading} onRefresh={refresh}
    ListHeaderComponent={error ? <TouchableOpacity accessibilityRole="button" onPress={refresh}>
      <Text style={{ color: COLORS.danger }}>Could not load notifications. Tap to retry.</Text>
    </TouchableOpacity> : null}
    ListEmptyComponent={loading ? <ActivityIndicator color={COLORS.primary} /> : !error && <Text>No notifications yet.</Text>}
    renderItem={({ item }) => <TouchableOpacity accessibilityRole="button" onPress={() => open(item)}
      style={{ borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, padding: SPACING.md, backgroundColor: COLORS.surface }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
        <Text style={{ color: COLORS.text, fontWeight: '700', flex: 1 }}>{item.title}</Text>
        {!item.read && <Text style={{ color: COLORS.primary, fontWeight: '700' }}>New</Text>}
      </View>
      <Text style={{ color: COLORS.textSecondary, marginTop: 4 }}>{item.message}</Text>
    </TouchableOpacity>}
  />;
}
