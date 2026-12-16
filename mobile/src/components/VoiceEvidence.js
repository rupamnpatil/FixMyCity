import React, { useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import client from '../api/client';
import { COLORS } from '../utils/theme';

export default function VoiceEvidence({ id, evidenceId }) {
  const player = useAudioPlayer();
  const status = useAudioPlayerStatus(player);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const play = async () => {
    if (status.playing) { player.pause(); return; }
    setBusy(true);
    setError('');
    try {
      const { data } = await client.get(`/reports/${id}/voice${evidenceId ? `/${evidenceId}` : ''}`);
      player.replace({ uri: data.url });
      player.play();
    } catch {
      setError('Could not open this recording.');
    } finally { setBusy(false); }
  };
  return <View style={{ marginVertical: 8 }}>
    <TouchableOpacity accessibilityRole="button" disabled={busy} onPress={play} style={{ minHeight: 44, justifyContent: 'center' }}>
      <Text style={{ color: COLORS.primary, fontWeight: '700' }}>
        {busy ? 'Opening recording…' : status.playing ? 'Pause voice evidence' : 'Play private voice evidence'}
      </Text>
    </TouchableOpacity>
    {Boolean(error) && <Text accessibilityLiveRegion="polite" style={{ color: COLORS.danger }}>{error}</Text>}
  </View>;
}
