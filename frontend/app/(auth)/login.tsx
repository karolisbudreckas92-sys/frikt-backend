import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { useRouter, Link } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/src/context/AuthContext';
import { colors, fonts} from '@/src/theme/colors';
import AsyncStorage from '@react-native-async-storage/async-storage';
import SocialSignInButtons from '@/src/components/SocialSignInButtons';
import { setBrowsing } from '@/src/services/browse';

// Custom Logo Mark Component - exact brand specs from SVG
// SVG proportions: top=358, middle=336 (94%), bottom=214 (60%), dot r=50
const LogoMark = () => {
  const iconHeight = 60;
  const barThickness = 16;
  const barRadius = 3;
  const barColor = '#383C41';
  const dotColor = '#EE4943';
  const dotSize = 18;
  const iconWidth = 66;
  const dotSpacing = 4;
  
  return (
    <View style={{ 
      height: iconHeight, 
      flexDirection: 'row',
    }}>
      {/* Bars container */}
      <View style={{ 
        width: iconWidth, 
        height: iconHeight,
        justifyContent: 'space-between',
      }}>
        {/* Top bar - 100% */}
        <View style={{ 
          width: iconWidth, 
          height: barThickness, 
          backgroundColor: barColor, 
          borderRadius: barRadius,
        }} />
        {/* Middle bar - 94% */}
        <View style={{ 
          width: iconWidth * 0.94, 
          height: barThickness, 
          backgroundColor: barColor, 
          borderRadius: barRadius,
        }} />
        {/* Bottom bar - 60% */}
        <View style={{ 
          width: iconWidth * 0.60, 
          height: barThickness, 
          backgroundColor: barColor, 
          borderRadius: barRadius,
        }} />
      </View>
      {/* Red dot - positioned between top and middle bars */}
      <View style={{ 
        width: dotSize, 
        height: dotSize, 
        backgroundColor: dotColor, 
        borderRadius: dotSize / 2,
        marginLeft: dotSpacing,
        marginTop: 16,
      }} />
    </View>
  );
};

export default function Login() {
  const router = useRouter();
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const handleLogin = async () => {
    if (!email.trim() || !password.trim()) {
      Alert.alert('Error', 'Please fill in all fields');
      return;
    }

    setIsLoading(true);
    try {
      await login(email.trim(), password);
      await AsyncStorage.setItem('onboarding_complete', 'true');
      router.replace('/(tabs)/home');
    } catch (error: any) {
      console.log('Login error:', JSON.stringify(error, null, 2));
      const errorMessage = error.response?.data?.detail || 
                          error.message || 
                          'Network error - please check your connection';
      Alert.alert('Login Failed', errorMessage);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.keyboardView}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.header}>
            <View style={styles.logoContainer}>
              <LogoMark />
              <Text style={styles.logoText}>frikt</Text>
            </View>
            <Text style={styles.tagline}>Share frictions. Find patterns.</Text>
          </View>

          <View style={styles.form}>
            <Text style={styles.title}>Welcome back</Text>
            <Text style={styles.subtitle}>Sign in to continue sharing problems</Text>

            <SocialSignInButtons
              mode="login"
              onSuccess={async (signedInUser) => {
                // Apple/Google on the login screen can also create a new account
                if (signedInUser && signedInUser.onboarding_completed === false) {
                  router.replace('/onboarding');
                  return;
                }
                await AsyncStorage.setItem('onboarding_complete', 'true');
                router.replace('/(tabs)/home');
              }}
            />

            <View style={styles.inputContainer}>
              <Ionicons name="mail-outline" size={20} color={colors.textMuted} style={styles.inputIcon} />
              <TextInput
                style={styles.input}
                placeholder="Email"
                placeholderTextColor={colors.textMuted}
                value={email}
                onChangeText={setEmail}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="off"
                textContentType="none"
              />
            </View>

            <View style={styles.inputContainer}>
              <Ionicons name="lock-closed-outline" size={20} color={colors.textMuted} style={styles.inputIcon} />
              <TextInput
                style={styles.input}
                placeholder="Password"
                placeholderTextColor={colors.textMuted}
                value={password}
                onChangeText={setPassword}
                secureTextEntry={!showPassword}
              />
              <TouchableOpacity onPress={() => setShowPassword(!showPassword)} style={styles.eyeButton}>
                <Ionicons
                  name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                  size={20}
                  color={colors.textMuted}
                />
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={[styles.button, isLoading && styles.buttonDisabled]}
              onPress={handleLogin}
              disabled={isLoading}
            >
              {isLoading ? (
                <ActivityIndicator color={colors.white} />
              ) : (
                <Text style={styles.buttonText}>Sign In</Text>
              )}
            </TouchableOpacity>

            <Link href="/(auth)/forgot-password" asChild>
              <TouchableOpacity style={styles.forgotPassword}>
                <Text style={styles.forgotPasswordText}>Forgot Password?</Text>
              </TouchableOpacity>
            </Link>

            <View style={styles.footer}>
              <Text style={styles.footerText}>Don't have an account? </Text>
              <Link href="/(auth)/register" asChild>
                <TouchableOpacity>
                  <Text style={styles.footerLink}>Sign Up</Text>
                </TouchableOpacity>
              </Link>
            </View>

            <TouchableOpacity
              onPress={async () => {
                await setBrowsing(true);
                router.replace('/(tabs)/home');
              }}
              style={{ alignSelf: 'center', paddingVertical: 14, marginTop: 4 }}
              data-testid="browse-first-btn"
            >
              <Text style={[styles.footerText, { textDecorationLine: 'underline' }]}>Look around first</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  keyboardView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 24,
  },
  header: {
    alignItems: 'center',
    marginBottom: 28, // 28px space below logo before "Welcome back"
  },
  logoContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 60, // Doubled from 30px
    marginBottom: 12,
  },
  logoText: {
    fontSize: 56, // Doubled from 28, // Bold,
    fontFamily: fonts.bold,
    color: '#2B2F36', // Wordmark color
    letterSpacing: -0.56, // -1% tracking
    marginLeft: 16, // Doubled from 8px
  },
  tagline: {
    fontSize: 16,
    color: colors.textSecondary,
    marginTop: 4,
  },
  form: {
    width: '100%',
  },
  title: {
    fontSize: 28,
    fontFamily: fonts.bold,
    color: '#2B2F36',
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 16,
    color: colors.textSecondary,
    marginBottom: 32,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 12,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  inputIcon: {
    paddingLeft: 16,
  },
  input: {
    flex: 1,
    paddingVertical: 16,
    paddingHorizontal: 12,
    fontSize: 16,
    color: '#2B2F36',
  },
  eyeButton: {
    padding: 16,
  },
  button: {
    backgroundColor: colors.primary,
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: 'center',
    marginTop: 8,
  },
  buttonDisabled: {
    backgroundColor: colors.disabledBg,
  },
  buttonText: {
    color: colors.white,
    fontSize: 16,
    fontFamily: fonts.semibold,
  },
  forgotPassword: {
    alignItems: 'center',
    marginTop: 16,
    padding: 8,
  },
  forgotPasswordText: {
    color: colors.primary,
    fontSize: 14,
    fontFamily: fonts.medium,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginTop: 24,
  },
  footerText: {
    color: colors.textSecondary,
    fontSize: 14,
  },
  footerLink: {
    color: colors.primary,
    fontSize: 14,
    fontFamily: fonts.semibold,
  },
});
