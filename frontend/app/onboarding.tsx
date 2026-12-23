import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Dimensions,
  FlatList,
  NativeSyntheticEvent,
  NativeScrollEvent,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import CategoryChip from '@/src/components/ui/CategoryChip';
import { colors } from '@/src/theme/colors';
import Button from '@/src/components/ui/Button';
import { GlassTextButton } from '@/src/components/ui/Glass';
import { useAuth } from '@/src/context/AuthContext';
import { markIntroSeen, setBrowsing } from '@/src/services/browse';
import { useGoHome } from '@/src/hooks/useGoHome';
import { Trans, useTranslation } from 'react-i18next';

// The app column is at most 640 wide (see _layout), so on an iPad the slides must not use the full window width
const width = Math.min(Dimensions.get('window').width, 640);
const CORAL = colors.coral;
const BG = colors.bg;
const DARK = colors.label;
const MUTED = colors.secondary;

const slides = [
  { kind: 'hook' as const, titleKey: 'onboarding.slide1Title' as const, bodyKey: 'onboarding.slide1Body' as const },
  { kind: 'relate' as const, titleKey: 'onboarding.slide2Title' as const, bodyKey: 'onboarding.slide2Body' as const },
  { kind: 'community' as const, titleKey: 'onboarding.slide3Title' as const, bodyKey: 'onboarding.slide3Body' as const, isLast: true },
];

/** An example frikt (a drawing of the app, not real data). */
function ExampleCard({ count, active }: { count: number; active?: boolean }) {
  const { t } = useTranslation();
  return (
    <View style={styles.card}>
      <View style={styles.cardMeta}>
        <CategoryChip categoryId="services" />
        <Text style={styles.cardMetaText}>{t('onboarding.exampleMeta')}</Text>
      </View>
      <Text style={styles.cardTitle}>{t('onboarding.exampleTitle')}</Text>
      <Text style={styles.cardBody}>{t('onboarding.exampleBody')}</Text>
      <View style={[styles.relatePill, active && styles.relatePillOn]}>
        <Ionicons name={active ? 'heart' : 'heart-outline'} size={20} color={active ? CORAL : MUTED} />
        <Text style={[styles.relateText, active && { color: CORAL }]}>{t('onboarding.exampleRelate', { count })}</Text>
      </View>
    </View>
  );
}

/** Slide 2: the "Me pasa" counter climbs from 1 to 47 while the slide is showing. */
function RelateExample({ visible }: { visible: boolean }) {
  const { t } = useTranslation();
  const [count, setCount] = useState(1);
  useEffect(() => {
    if (!visible) { setCount(1); return; }
    const id = setInterval(() => setCount((c) => Math.min(47, c + 2)), 60);
    return () => clearInterval(id);
  }, [visible]);
  return (
    <View style={styles.illustration}>
      <ExampleCard count={count} active={count > 1} />
      <View style={styles.avatars}>
        {[['L', '#1E3A5F', '#6CA8FF'], ['M', '#1B3D2F', '#5FD39A'], ['S', '#3D2A25', '#FF7A59']].map(([l, bg, fg], i) => (
          <View key={l} style={[styles.avatar, { backgroundColor: bg, marginLeft: i ? -10 : 0 }]}>
            <Text style={[styles.avatarText, { color: fg }]}>{l}</Text>
          </View>
        ))}
        <Text style={styles.avatarsText}>{t('onboarding.exampleOthers')}</Text>
      </View>
    </View>
  );
}

/** Slide 3: a community header with its top frikts. */
function CommunityExample() {
  const { t } = useTranslation();
  const rows: [string, number, boolean][] = [
    [t('onboarding.communityRow1'), 47, true],
    [t('onboarding.communityRow2'), 22, false],
    [t('onboarding.communityRow3'), 19, false],
  ];
  return (
    <View style={styles.illustration}>
      <View style={styles.card}>
        <View style={styles.communityHead}>
          {/* i18n-ignore: example community name */}
          <View style={styles.communityAvatar}><Text style={styles.communityAvatarText}>GB</Text></View>
          {/* i18n-ignore */}
          <Text style={styles.communityName}>Gym Bros</Text>
          <Text style={styles.cardMetaText}>{t('onboarding.communityMembers', { count: 128 })}</Text>
        </View>
        {rows.map(([title, n, on], i) => (
          <View key={i} style={[styles.row, i > 0 && styles.rowBorder]}>
            <Text style={styles.rowTitle} numberOfLines={1}>{title}</Text>
            <Ionicons name={on ? 'heart' : 'heart-outline'} size={16} color={on ? CORAL : MUTED} />
            <Text style={[styles.rowCount, on && { color: CORAL }]}>{n}</Text>
          </View>
        ))}
      </View>
      <View style={styles.linkPill}>
        <Ionicons name="qr-code-outline" size={18} color={DARK} />
        {/* i18n-ignore */}
        <Text style={styles.linkText}>frikt.com/gymbros</Text>
      </View>
    </View>
  );
}

export default function Onboarding() {
  const { t } = useTranslation();
  const router = useRouter();
  const { user } = useAuth();
  const goHome = useGoHome();
  const [currentIndex, setCurrentIndex] = useState(0);
  const [pageHeight, setPageHeight] = useState(0);
  const flatListRef = useRef<FlatList>(null);

  // The intro comes first, before any account: after it people land on the feed and are
  // only asked to sign up when they want to post, relate or comment.
  const completeOnboarding = async () => {
    await markIntroSeen();
    if (!user) await setBrowsing(true);
    goHome();
  };

  const goToSignIn = async () => {
    await markIntroSeen();
    router.replace('/(auth)/login');
  };

  const goNext = () => {
    if (currentIndex < slides.length - 1) {
      flatListRef.current?.scrollToIndex({ index: currentIndex + 1, animated: true });
    }
  };

  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const index = Math.round(event.nativeEvent.contentOffset.x / width);
    if (index !== currentIndex) {
      setCurrentIndex(index);
    }
  };

  const renderSlide = ({ item, index }: { item: typeof slides[0]; index: number }) => (
    <View style={[styles.slide, pageHeight ? { height: pageHeight } : null]}>
      {item.kind === 'hook' ? (
        <View style={styles.illustration}><ExampleCard count={1} /></View>
      ) : item.kind === 'relate' ? (
        <RelateExample visible={currentIndex === index} />
      ) : (
        <CommunityExample />
      )}
      <Text style={styles.title} accessibilityRole="header">
        {t(item.titleKey)}
      </Text>
      <Text style={styles.body}>{t(item.bodyKey)}</Text>
    </View>
  );

  const isLast = currentIndex >= slides.length - 1;

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.topBar}>
        {!isLast ? <GlassTextButton title={t('common.skip')} onPress={completeOnboarding} testID="onboarding-skip-btn" /> : null}
      </View>

      <View style={{ flex: 1 }} onLayout={(e) => setPageHeight(e.nativeEvent.layout.height)}>
      <FlatList
        ref={flatListRef}
        data={slides}
        renderItem={renderSlide}
        keyExtractor={(_, i) => String(i)}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onScroll={onScroll}
        scrollEventThrottle={16}
        bounces={false}
        getItemLayout={(_, index) => ({
          length: width,
          offset: width * index,
          index,
        })}
      />
      </View>

      <View style={styles.bottom}>
        <View style={styles.dots} accessibilityLabel={t('onboarding.pageOf', { current: currentIndex + 1, total: slides.length })} accessible>
          {slides.map((_, i) => (
            <View key={i} style={[styles.dot, i === currentIndex ? styles.dotActive : styles.dotInactive]} />
          ))}
        </View>
        <Button
          title={isLast ? t('onboarding.seeWhatsBugging') : t('common.continue')}
          onPress={isLast ? completeOnboarding : goNext}
          testID={isLast ? 'onboarding-get-started-btn' : `onboarding-next-btn-${currentIndex}`}
          style={{ alignSelf: 'stretch' }}
        />
        {!user ? (
          <TouchableOpacity
            onPress={goToSignIn}
            style={styles.signInLink}
            accessibilityRole="button"
            testID="onboarding-sign-in-btn"
          >
            <Text style={styles.signInText}>
              <Trans i18nKey="auth.haveAccountSignIn" components={{ b: <Text style={styles.signInTextBold} /> }} />
            </Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: BG,
  },
  topBar: {
    height: 58,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingHorizontal: 16,
  },
  slide: {
    width,
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 32,
    paddingBottom: 40,
  },
  illustration: { alignSelf: 'stretch', marginBottom: 36, alignItems: 'center' },
  card: { alignSelf: 'stretch', backgroundColor: colors.card, borderRadius: 24, padding: 18 },
  cardMeta: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardMetaText: { fontSize: 14, color: MUTED },
  cardTitle: { fontSize: 22, lineHeight: 27, fontWeight: '700', color: DARK, marginTop: 12 },
  cardBody: { fontSize: 16, lineHeight: 22, color: MUTED, marginTop: 4 },
  relatePill: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', minHeight: 44, paddingHorizontal: 16, borderRadius: 22, backgroundColor: colors.fill, marginTop: 14 },
  relatePillOn: { backgroundColor: colors.tint },
  relateText: { fontSize: 17, fontWeight: '600', color: MUTED },
  avatars: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch', marginTop: 14, paddingHorizontal: 4 },
  avatar: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: BG },
  avatarText: { fontSize: 13, fontWeight: '700' },
  avatarsText: { fontSize: 14, color: MUTED, marginLeft: 10, flexShrink: 1 },
  communityHead: { alignItems: 'center', marginBottom: 8 },
  communityAvatar: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.button, alignItems: 'center', justifyContent: 'center' },
  communityAvatarText: { fontSize: 20, fontWeight: '800', color: colors.onButton },
  communityName: { fontSize: 20, fontWeight: '700', color: DARK, marginTop: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 12 },
  rowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.cardBorder },
  rowTitle: { flex: 1, fontSize: 16, color: DARK },
  rowCount: { fontSize: 16, fontWeight: '600', color: MUTED, minWidth: 24, textAlign: 'right' },
  linkPill: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 14, minHeight: 40, paddingHorizontal: 16, borderRadius: 20, backgroundColor: colors.card },
  linkText: { fontSize: 17, fontWeight: '600', color: DARK },
  title: {
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '700',
    color: DARK,
    textAlign: 'center',
  },
  body: {
    fontSize: 17,
    lineHeight: 24,
    color: MUTED,
    textAlign: 'center',
    marginTop: 12,
  },
  bottom: {
    paddingHorizontal: 16,
    paddingBottom: 16,
    alignItems: 'center',
  },
  dots: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 20,
  },
  signInLink: { minHeight: 44, justifyContent: 'center', alignItems: 'center', marginTop: 6, paddingHorizontal: 12 },
  signInText: { fontSize: 15, color: MUTED },
  signInTextBold: { fontWeight: '600', color: colors.accentText },
  dot: {
    height: 8,
    borderRadius: 4,
  },
  dotActive: {
    width: 22,
    backgroundColor: CORAL,
  },
  dotInactive: {
    width: 8,
    backgroundColor: colors.secondary,
    opacity: 0.35,
  },
});
