import React, { useState, useRef } from 'react';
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
import AsyncStorage from '@react-native-async-storage/async-storage';
import { colors } from '@/src/theme/colors';
import Button from '@/src/components/ui/Button';
import { GlassTextButton } from '@/src/components/ui/Glass';

const { width } = Dimensions.get('window');
const CORAL = colors.coral;
const BG = colors.bg;
const DARK = colors.label;
const MUTED = colors.secondary;

const slides = [
  {
    icon: 'megaphone-outline' as const,
    title: "What's bothering you today?",
    body: 'Say it in one sentence. Anonymous by default. It takes 30 seconds.',
  },
  {
    icon: 'people-outline' as const,
    title: 'See who feels it too',
    body: 'People tap Relate when they feel the same. The frustrations most people relate to rise to the top.',
  },
  {
    icon: 'home-outline' as const,
    title: 'Your own communities',
    body: 'Join your building, gym or group with a link or code, or create one in a minute and see what your people keep repeating.',
    isLast: true,
  },
];

export default function Onboarding() {
  const router = useRouter();
  const [currentIndex, setCurrentIndex] = useState(0);
  const [pageHeight, setPageHeight] = useState(0);
  const flatListRef = useRef<FlatList>(null);

  const completeOnboarding = async () => {
    await AsyncStorage.setItem('onboarding_complete', 'true');
    router.replace('/(tabs)/home');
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

  const renderSlide = ({ item }: { item: typeof slides[0]; index: number }) => (
    <View style={[styles.slide, pageHeight ? { height: pageHeight } : null]}>
      <Ionicons name={item.icon} size={56} color={CORAL} style={{ marginBottom: 28 }} />
      <Text style={styles.title} accessibilityRole="header">
        {item.title}
      </Text>
      <Text style={styles.body}>{item.body}</Text>
    </View>
  );

  const isLast = currentIndex >= slides.length - 1;

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.topBar}>
        {!isLast ? <GlassTextButton title="Skip" onPress={completeOnboarding} testID="onboarding-skip-btn" /> : null}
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
        <View style={styles.dots} accessibilityLabel={`Page ${currentIndex + 1} of ${slides.length}`} accessible>
          {slides.map((_, i) => (
            <View key={i} style={[styles.dot, i === currentIndex ? styles.dotActive : styles.dotInactive]} />
          ))}
        </View>
        <Button
          title={isLast ? 'Get Started' : 'Continue'}
          onPress={isLast ? completeOnboarding : goNext}
          testID={isLast ? 'onboarding-get-started-btn' : `onboarding-next-btn-${currentIndex}`}
          style={{ alignSelf: 'stretch' }}
        />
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
