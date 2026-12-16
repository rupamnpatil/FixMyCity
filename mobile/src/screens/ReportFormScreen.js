import React, { useEffect, useRef, useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet,
  ScrollView, Image, Alert, ActivityIndicator,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioRecorder } from 'expo-audio';
import client from '../api/client';
import { CATEGORIES } from '../utils/categories';
import { COLORS, SPACING, RADIUS, SHADOWS } from '../utils/theme';

export default function ReportFormScreen({ navigation }) {
  const [category, setCategory] = useState('pothole');
  const [description, setDescription] = useState('');
  const [address, setAddress] = useState('');
  const [image, setImage] = useState(null);
  const [voice, setVoice] = useState(null);
  const [capture, setCapture] = useState(null);
  const [phase, setPhase] = useState('idle');
  const [submitting, setSubmitting] = useState(false);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const timer = useRef(null);

  useEffect(() => () => {
    clearTimeout(timer.current);
    void setAudioModeAsync({ allowsRecording: false }).catch(() => {});
  }, []);

  const startCapture = async (modality) => {
    const permission = await Location.requestForegroundPermissionsAsync();
    if (!permission.granted) throw new Error('Allow location access to report where you are.');
    const fix = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
    const { longitude: lng, latitude: lat, accuracy } = fix.coords;
    const { data } = await client.post('/reports/capture', {
      lng, lat, accuracy, timestamp: fix.timestamp, modality,
    });
    return { ...data, lat, lng };
  };

  const takePhoto = async () => {
    setPhase('working');
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) throw new Error('Allow camera access to take a report photo.');
      const nextCapture = await startCapture('photo');
      const result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.65, exif: false });
      if (!result.canceled) {
        setImage(result.assets[0]);
        setVoice(null);
        setCapture(nextCapture);
      }
    } catch (err) {
      Alert.alert('Camera evidence', err.response?.data?.message || err.message);
    } finally {
      setPhase('idle');
    }
  };

  const pendingRecording = useRef(null);
  const stopVoice = async () => {
    if (!pendingRecording.current) return;
    const nextCapture = pendingRecording.current;
    pendingRecording.current = null;
    clearTimeout(timer.current);
    setPhase('working');
    try {
      await recorder.stop();
      if (!recorder.uri) throw new Error('No audio was recorded. Try again.');
      const web = recorder.uri.startsWith('blob:');
      const blob = web ? await fetch(recorder.uri).then((result) => result.blob()) : null;
      setVoice({ uri: recorder.uri, blob });
      setImage(null);
      setCapture(nextCapture);
    } catch (err) {
      Alert.alert('Voice evidence', err.message);
    } finally {
      await setAudioModeAsync({ allowsRecording: false }).catch(() => {});
      setPhase('idle');
    }
  };

  const recordVoice = async () => {
    setPhase('working');
    try {
      const permission = await AudioModule.requestRecordingPermissionsAsync();
      if (!permission.granted) throw new Error('Allow microphone access to record a voice report.');
      const nextCapture = await startCapture('voice');
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      pendingRecording.current = nextCapture;
      setPhase('recording');
      timer.current = setTimeout(stopVoice, 45000);
    } catch (err) {
      await setAudioModeAsync({ allowsRecording: false }).catch(() => {});
      setPhase('idle');
      Alert.alert('Voice evidence', err.response?.data?.message || err.message);
    }
  };

  const handleSubmit = async () => {
    if (!description.trim() && !voice) return Alert.alert('Missing description', 'Please describe the issue.');
    if (!image && !voice) return Alert.alert('Evidence required', 'Take a photo or record a voice note.');
    if (!capture || Date.parse(capture.expiresAt) <= Date.now()) {
      return Alert.alert('Capture expired', 'Take a new photo or record again at the issue location.');
    }

    setSubmitting(true);
    try {
      const formData = new FormData();
      if (voice?.blob) {
        const type = voice.blob.type.split(';')[0];
        formData.append('voice', voice.blob.slice(0, voice.blob.size, type), `report.${type.split('/')[1]}`);
      } else if (voice) {
        formData.append('voice', { uri: voice.uri, name: 'report.m4a', type: 'audio/mp4' });
      } else if (image.file) {
        formData.append('photo', image.file);
      } else {
        formData.append('photo', { uri: image.uri, name: image.fileName || 'report.jpg', type: image.mimeType || 'image/jpeg' });
      }
      formData.append('category', category);
      formData.append('description', description.trim() || 'See private voice evidence.');
      formData.append('captureId', capture.captureId);
      formData.append('address', address);

      const res = await client.post('/reports', formData);

      if (res.data.merged) {
        Alert.alert('Duplicate Detected', res.data.message);
      } else {
        Alert.alert('Report Submitted', 'You earned 10 civic points.');
      }
      navigation.replace('ReportDetail', { id: res.data.report._id });
    } catch (err) {
      if (err.response?.status === 409) setCapture(null);
      Alert.alert('Error', err.response?.data?.message || 'Failed to submit');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <View style={styles.locationCard}>
        <Text style={styles.locationLabel}>Reported at</Text>
        <Text style={styles.locationCoords}>
          {capture ? `${capture.lat.toFixed(5)}°, ${capture.lng.toFixed(5)}°` : 'GPS is captured with your evidence'}
        </Text>
      </View>

      <Text style={styles.sectionTitle}>Category</Text>
      <View style={styles.grid}>
        {CATEGORIES.map((c) => (
          <TouchableOpacity
            key={c.id}
            style={[styles.catCard, category === c.id && styles.catCardActive]}
            onPress={() => setCategory(c.id)}
            activeOpacity={0.8}
          >
            <Text style={styles.catEmoji}>{c.emoji}</Text>
            <Text
              style={[styles.catLabel, category === c.id && styles.catLabelActive]}
              numberOfLines={1}
            >
              {c.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <Text style={styles.sectionTitle}>Description</Text>
      <TextInput
        style={[styles.input, styles.textarea]}
        placeholder="Describe what you observed..."
        placeholderTextColor={COLORS.textMuted}
        value={description}
        onChangeText={setDescription}
        multiline
        numberOfLines={4}
        maxLength={500}
      />

      <Text style={styles.sectionTitle}>Address (optional)</Text>
      <TextInput
        style={styles.input}
        placeholder="Landmark, street name"
        placeholderTextColor={COLORS.textMuted}
        value={address}
        onChangeText={setAddress}
      />

      <Text style={styles.sectionTitle}>On-site evidence</Text>
      {image && <Image source={{ uri: image.uri }} style={styles.preview} />}
      {voice && <Text style={styles.locationCoords}>Voice recording ready</Text>}
      <View style={styles.photoRow}>
        <TouchableOpacity style={styles.photoBtn} onPress={takePhoto} disabled={phase !== 'idle' || submitting} activeOpacity={0.8}>
          <Text style={styles.photoBtnLabel}>Camera</Text>
          <Text style={styles.photoBtnHint}>Capture</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.photoBtn} onPress={phase === 'recording' ? stopVoice : recordVoice} disabled={phase === 'working' || submitting} activeOpacity={0.8}>
          <Text style={styles.photoBtnLabel}>{phase === 'recording' ? 'Stop recording' : 'Record voice'}</Text>
          <Text style={styles.photoBtnHint}>Up to 45 seconds</Text>
        </TouchableOpacity>
      </View>

      <TouchableOpacity
        style={[styles.submit, (submitting || phase !== 'idle') && { opacity: 0.6 }]}
        onPress={handleSubmit}
        disabled={submitting || phase !== 'idle'}
        activeOpacity={0.85}
      >
        {submitting ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <Text style={styles.submitText}>Submit Report</Text>
        )}
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  content: { padding: SPACING.lg, paddingBottom: 60 },

  locationCard: {
    backgroundColor: COLORS.surface, padding: SPACING.lg,
    borderRadius: RADIUS.lg, borderWidth: 1, borderColor: COLORS.border,
    marginBottom: SPACING.lg, ...SHADOWS.sm,
  },
  locationLabel: {
    fontSize: 10, fontWeight: '800', color: COLORS.accent,
    textTransform: 'uppercase', letterSpacing: 1,
  },
  locationCoords: {
    fontSize: 16, fontWeight: '700', color: COLORS.text,
    marginTop: 4, letterSpacing: -0.2,
  },

  sectionTitle: {
    fontSize: 11, fontWeight: '800', color: COLORS.textSecondary,
    textTransform: 'uppercase', letterSpacing: 0.8,
    marginTop: SPACING.lg, marginBottom: SPACING.md,
  },

  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  catCard: {
    width: '31.5%', paddingVertical: 12, paddingHorizontal: 6,
    backgroundColor: COLORS.surface, borderRadius: RADIUS.md,
    borderWidth: 1, borderColor: COLORS.border,
    alignItems: 'center',
  },
  catCardActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  catEmoji: { fontSize: 20, marginBottom: 4 },
  catLabel: {
    fontSize: 10, fontWeight: '700', color: COLORS.textSecondary,
    textAlign: 'center', letterSpacing: 0.2,
  },
  catLabelActive: { color: '#fff' },

  input: {
    backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border,
    borderRadius: RADIUS.md, padding: 14, fontSize: 14,
    color: COLORS.text, ...SHADOWS.sm,
  },
  textarea: { height: 100, textAlignVertical: 'top' },

  preview: {
    width: '100%', height: 200, borderRadius: RADIUS.md,
    marginBottom: SPACING.md, backgroundColor: COLORS.surfaceAlt,
  },
  photoRow: { flexDirection: 'row', gap: 10 },
  photoBtn: {
    flex: 1, paddingVertical: SPACING.lg, backgroundColor: COLORS.surface,
    borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.border,
    alignItems: 'center',
  },
  photoBtnLabel: { fontSize: 13, fontWeight: '800', color: COLORS.text, letterSpacing: 0.2 },
  photoBtnHint: {
    fontSize: 10, fontWeight: '700', color: COLORS.textMuted,
    marginTop: 3, textTransform: 'uppercase', letterSpacing: 0.6,
  },

  submit: {
    backgroundColor: COLORS.primary, paddingVertical: 16,
    borderRadius: RADIUS.md, alignItems: 'center', marginTop: SPACING.xxl,
  },
  submitText: { color: '#fff', fontSize: 15, fontWeight: '800', letterSpacing: 0.3 },
});
