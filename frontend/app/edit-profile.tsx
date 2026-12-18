import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Image,
  ActivityIndicator,
  Alert,
  Switch,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { colors, radius, fonts} from '@/src/theme/colors';
import { showToast } from '@/src/services/toast';
import { api } from '@/src/services/api';
import { useAuth } from '@/src/context/AuthContext';
import Toast from 'react-native-root-toast';
import ScreenHeader from '@/src/components/ui/ScreenHeader';
import { GlassTextButton } from '@/src/components/ui/Glass';
import { useTranslation } from 'react-i18next';

export default function EditProfile() {
  const { t } = useTranslation();
  const router = useRouter();
  const { user, refreshUser } = useAuth();
  
  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [city, setCity] = useState('');
  const [showCity, setShowCity] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [hasChanges, setHasChanges] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);

  useEffect(() => {
    if (user) {
      setDisplayName(user.displayName || user.name || '');
      setBio(user.bio || '');
      setCity(user.city || '');
      setShowCity(user.showCity || false);
      setAvatarUrl(user.avatarUrl || null);
    }
  }, [user]);

  // Track changes
  useEffect(() => {
    if (user) {
      const nameChanged = displayName !== (user.displayName || user.name || '');
      const bioChanged = bio !== (user.bio || '');
      const cityChanged = city !== (user.city || '');
      const showCityChanged = showCity !== (user.showCity || false);
      const avatarChanged = avatarUrl !== (user.avatarUrl || null);
      setHasChanges(nameChanged || bioChanged || cityChanged || showCityChanged || avatarChanged);
    }
  }, [displayName, bio, city, showCity, avatarUrl, user]);

  const validateName = (name: string): boolean => {
    const trimmed = name.trim();
    if (trimmed.length < 2 || trimmed.length > 20) return false;
    const hasAlphanumeric = /[a-zA-Z0-9]/.test(trimmed);
    return hasAlphanumeric;
  };

  const isNameValid = validateName(displayName);


  const pickImage = async () => {
    const permissionResult = await ImagePicker.requestMediaLibraryPermissionsAsync();
    
    if (!permissionResult.granted) {
      Alert.alert(t('profile.edit.permissionNeeded'), t('profile.edit.pleaseAllowAccessToYour'));
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.7,
      base64: true,
    });

    if (!result.canceled && result.assets[0]) {
      await uploadImage(result.assets[0]);
    }
  };

  const uploadImage = async (asset: ImagePicker.ImagePickerAsset) => {
    setIsUploading(true);
    try {
      const response = await api.uploadAvatarBase64(asset.base64!, asset.mimeType || 'image/jpeg');
      setAvatarUrl(response.url);
    } catch (error) {
      console.error('Upload error:', error);
      showToast(t('profile.edit.failedToUploadPhoto'), true);
    } finally {
      setIsUploading(false);
    }
  };

  const handleSave = async () => {
    if (!isNameValid) {
      showToast(t('profile.edit.nameMustBe220'), true);
      return;
    }

    setIsLoading(true);
    setNameError(null);
    try {
      await api.updateProfile({
        displayName: displayName.trim(),
        bio: bio.trim(),
        city: city.trim(),
        showCity,
        avatarUrl,
      });
      await refreshUser();
      
      // Show success toast
      showToast(t('profile.edit.profileUpdated'));
      
      // Navigate back immediately
      router.back();
    } catch (error: any) {
      // Check for 409 Conflict (name taken)
      if (error?.response?.status === 409) {
        setNameError(t('profile.edit.nameAlreadyTakenTryAnother'));
        showToast(t('profile.edit.nameAlreadyTakenTryAnother'), true);
      } else if (error?.response?.status === 400 && error?.response?.data?.detail) {
        // Surface backend validation errors (e.g. profanity filter, length, format)
        showToast(error.response.data.detail, true);
      } else {
        showToast(t('profile.edit.couldntSaveTryAgain'), true);
      }
    } finally {
      setIsLoading(false);
    }
  };

  const getInitial = () => {
    return (displayName || user?.name || 'U').charAt(0).toUpperCase();
  };

  const getSaveButtonText = () => {
    if (isLoading) return t('profile.edit.saving');
    if (isUploading) return t('profile.edit.uploading');
    return t('common.save');
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <KeyboardAvoidingView 
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.keyboardView}
      >
        <ScreenHeader
          title={t('profile.edit.editProfile')}
          close
          right={
            <GlassTextButton
              title={getSaveButtonText()}
              primary
              onPress={handleSave}
              disabled={!isNameValid || isLoading || isUploading}
              testID="edit-profile-save"
            />
          }
        />

        <ScrollView style={styles.content} keyboardShouldPersistTaps="handled">
          {/* Avatar Section */}
          <View style={styles.avatarSection}>
            <TouchableOpacity onPress={pickImage} disabled={isUploading}>
              <View style={styles.avatarContainer}>
                {avatarUrl ? (
                  <Image source={{ uri: avatarUrl }} style={styles.avatar} />
                ) : (
                  <View style={styles.avatarPlaceholder}>
                    <Text style={styles.avatarInitial}>{getInitial()}</Text>
                  </View>
                )}
                {isUploading && (
                  <View style={styles.uploadingOverlay}>
                    <ActivityIndicator color={colors.onButton} />
                  </View>
                )}
                <View style={styles.cameraIcon}>
                  <Ionicons name="camera" size={16} color={colors.onButton} />
                </View>
              </View>
            </TouchableOpacity>
            <TouchableOpacity onPress={pickImage} disabled={isUploading}>
              <Text style={styles.changePhotoText}>
                {avatarUrl ? t('profile.edit.changePhoto') : t('profile.edit.addPhoto')}
              </Text>
            </TouchableOpacity>
          </View>

          {/* Form Fields */}
          <View style={styles.form}>
            {/* Name Field */}
            <View style={styles.fieldContainer}>
              <Text style={styles.fieldLabel}>{t('profile.edit.nameOrNickname')}</Text>
              <TextInput
                style={[styles.input, ((!isNameValid && displayName.length > 0) || nameError) && styles.inputError]}
                value={displayName}
                onChangeText={(text) => {
                  setDisplayName(text);
                  setNameError(null); // Clear error when typing
                }}
                placeholder={t('profile.edit.pickANamePeopleWill')}
                placeholderTextColor={colors.secondary}
                maxLength={20}
                autoCapitalize="words"
                autoComplete="off"
                autoCorrect={false}
                textContentType="none"
              />
              {nameError && (
                <Text style={styles.errorText}>{nameError}</Text>
              )}
              {!nameError && !isNameValid && displayName.length > 0 && (
                <Text style={styles.errorText}>{t('profile.edit.220CharactersMustInclude')}</Text>
              )}
              <View style={styles.fieldFooter}>
                <Text style={styles.helperText}>{t('profile.edit.mustBeUnique')}</Text>
                <Text style={styles.charCount}>{displayName.length}/20</Text>
              </View>
            </View>

            {/* Bio Field */}
            <View style={styles.fieldContainer}>
              <Text style={styles.fieldLabel}>{t('profile.edit.bioOptional')}</Text>
              <TextInput
                style={[styles.input, styles.bioInput]}
                value={bio}
                onChangeText={setBio}
                placeholder={t('profile.edit.tellOthersAboutYourself')}
                placeholderTextColor={colors.secondary}
                maxLength={80}
                multiline={false}
                autoComplete="off"
                autoCorrect={false}
                textContentType="none"
              />
              <Text style={styles.charCount}>{bio.length}/80</Text>
            </View>

            {/* City Field */}
            <View style={styles.fieldContainer}>
              <Text style={styles.fieldLabel}>{t('profile.edit.cityOptional')}</Text>
              <TextInput
                style={styles.input}
                value={city}
                onChangeText={setCity}
                placeholder={t('profile.edit.yourCity')}
                placeholderTextColor={colors.secondary}
                maxLength={50}
                autoComplete="off"
                autoCorrect={false}
                textContentType="none"
              />
            </View>

            {/* Show City Toggle */}
            <View style={styles.toggleContainer}>
              <View style={styles.toggleInfo}>
                <Text style={styles.toggleLabel}>{t('profile.edit.showMyCityOnMy')}</Text>
                <Text style={styles.toggleDescription}>{t('profile.edit.letOthersSeeWhereYoure')}</Text>
              </View>
              <Switch
                value={showCity}
                onValueChange={setShowCity}
                trackColor={{ false: colors.fill, true: colors.button }}
                thumbColor="#FFFFFF"
                accessibilityLabel={t('profile.edit.showMyCityOnMy')}
              />
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  keyboardView: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.surface,
  },
  headerButton: {
    minWidth: 60,
  },
  headerButtonDisabled: {
    opacity: 0.5,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.text,
  },
  cancelText: {
    fontSize: 17,
    color: colors.textSecondary,
  },
  saveText: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.accentText,
    textAlign: 'right',
  },
  saveTextDisabled: {
    color: colors.secondary,
  },
  content: { flex: 1 },
  avatarSection: { alignItems: 'center', paddingTop: 12, paddingBottom: 8 },
  avatarContainer: {
    position: 'relative',
    marginBottom: 12,
  },
  avatar: { width: 96, height: 96, borderRadius: 48 },
  avatarPlaceholder: { width: 96, height: 96, borderRadius: 48, backgroundColor: colors.button, alignItems: 'center', justifyContent: 'center' },
  avatarInitial: { fontSize: 40, fontWeight: '700', color: colors.onButton },
  uploadingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 50,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  cameraIcon: { position: 'absolute', right: 0, bottom: 0, width: 32, height: 32, borderRadius: 16, backgroundColor: colors.button, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: colors.bg },
  changePhotoText: { fontSize: 17, fontWeight: '600', color: colors.accentText, marginTop: 10, paddingVertical: 6 },
  form: { paddingHorizontal: 16, paddingBottom: 40 },
  fieldContainer: { marginTop: 22 },
  fieldLabel: { fontSize: 15, lineHeight: 20, fontWeight: '600', color: colors.label, marginLeft: 4, marginBottom: 8 },
  input: { backgroundColor: colors.card, borderRadius: 22, paddingHorizontal: 18, paddingVertical: 14, minHeight: 52, fontSize: 17, color: colors.label },
  inputError: { borderWidth: 1, borderColor: colors.destructive },
  bioInput: { },
  errorText: { fontSize: 13, lineHeight: 18, color: colors.destructive, marginTop: 6, marginLeft: 4 },
  charCount: { fontSize: 13, color: colors.secondary, textAlign: 'right', marginTop: 6, marginRight: 4 },
  fieldFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  helperText: { fontSize: 13, color: colors.secondary, marginTop: 6, marginLeft: 4 },
  toggleContainer: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card, borderRadius: 28, paddingHorizontal: 18, paddingVertical: 14, marginTop: 22, gap: 12 },
  toggleInfo: { flex: 1 },
  toggleLabel: { fontSize: 17, lineHeight: 22, color: colors.label },
  toggleDescription: { fontSize: 13, lineHeight: 18, color: colors.secondary, marginTop: 2 },
});
