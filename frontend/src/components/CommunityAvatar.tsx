import React from 'react';
import { View, Text, Image, StyleSheet, ViewStyle } from 'react-native';
import { fonts } from '../theme/colors';

// Soft background + strong text, picked from the community name so it's stable
const PALETTE = [
  { bg: '#FBE3DA', fg: '#C24A2B' }, // coral
  { bg: '#E3ECFB', fg: '#2D5BB5' }, // blue
  { bg: '#E2F1E7', fg: '#2E7D4F' }, // green
  { bg: '#FDF0D9', fg: '#A8650F' }, // amber
  { bg: '#ECE6FB', fg: '#6246C2' }, // violet
  { bg: '#FBE4EF', fg: '#B23A73' }, // pink
  { bg: '#DFF2F3', fg: '#1F7A80' }, // teal
];

export function initialsOf(name?: string | null): string {
  const words = (name || '').replace(/[^A-Za-z0-9\u00C0-\u024F\s]/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'F';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

export function communityColors(name?: string | null) {
  let hash = 0;
  for (const ch of name || '') hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[hash % PALETTE.length];
}

interface Props {
  name?: string | null;
  avatarUrl?: string | null;
  size?: number;
  /** Solid style: strong background with white initials (community header) */
  solid?: boolean;
  style?: ViewStyle;
}

export default function CommunityAvatar({ name, avatarUrl, size = 44, solid = false, style }: Props) {
  const radius = Math.round(size * 0.28);
  if (avatarUrl) {
    return <Image source={{ uri: avatarUrl }} style={[{ width: size, height: size, borderRadius: radius }, style as any]} />;
  }
  const c = communityColors(name);
  return (
    <View
      style={[
        styles.box,
        { width: size, height: size, borderRadius: radius, backgroundColor: solid ? c.fg : c.bg },
        style,
      ]}
    >
      <Text style={[styles.text, { fontSize: Math.round(size * 0.36), color: solid ? '#fff' : c.fg }]}>
        {initialsOf(name)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', justifyContent: 'center' },
  text: { fontFamily: fonts.bold },
});
