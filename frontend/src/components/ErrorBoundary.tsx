import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { colors } from '@/src/theme/colors';
import i18n from '@/src/i18n';

interface ErrorBoundaryProps {
  screenName: string;
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  errorInfo: React.ErrorInfo | null;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, error: null, errorInfo: null };

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    this.setState({ errorInfo });
    console.error(`[ErrorBoundary:${this.props.screenName}]`, error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <View style={s.container}>
          <ScrollView contentContainerStyle={s.scroll}>
            <Text style={s.title}>{i18n.t('errors.boundary.title')}</Text>
            <Text style={s.body}>{i18n.t('errors.boundary.body')}</Text>
            <TouchableOpacity
              style={s.btn}
              onPress={() => this.setState({ hasError: false, error: null, errorInfo: null })}
              accessibilityRole="button"
            >
              <Text style={s.btnText}>{i18n.t('common.tryAgain')}</Text>
            </TouchableOpacity>
            {/* Details for us, kept small (Sentry also gets the full report) */}
            <Text style={s.label}>{i18n.t('errors.boundary.details', { screen: this.props.screenName })}</Text>
            <Text style={s.error}>{this.state.error?.toString()}</Text>
          </ScrollView>
        </View>
      );
    }
    return this.props.children;
  }
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg, padding: 20, paddingTop: 60 },
  scroll: { paddingBottom: 100 },
  title: { fontSize: 28, lineHeight: 34, fontWeight: '700', color: colors.label, marginBottom: 20 },
  label: { fontSize: 15, fontWeight: '600', color: colors.secondary, marginTop: 16, marginBottom: 4 },
  error: { fontSize: 15, color: colors.label, fontFamily: 'monospace' },
  stack: { fontSize: 13, color: colors.secondary, fontFamily: 'monospace', lineHeight: 18 },
  btn: { marginTop: 30, backgroundColor: colors.button, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center' },
  btnText: { color: colors.onButton, fontSize: 17, fontWeight: '600' },
  body: { fontSize: 17, lineHeight: 24, color: colors.body },
});
