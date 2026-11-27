import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';

export const colors = {
  ink: '#20372f',
  muted: '#54695e',
  accent: '#345c43',
  mint: '#e9f0e6',
  background: '#f5f6f0',
  paper: '#fff',
  line: '#d9e2d7',
  danger: '#923b32',
};

export function Button({ label, onPress, disabled, tone = 'primary' }: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  tone?: 'primary' | 'secondary' | 'danger';
}) {
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        tone === 'primary' ? styles.primary : styles.secondary,
        (disabled || pressed) && styles.faded,
      ]}>
      <Text style={[
        styles.buttonText,
        tone === 'primary' && styles.primaryText,
        tone === 'danger' && styles.dangerText,
      ]}>{label}</Text>
    </Pressable>
  );
}

export function Field({ label, multiline, style, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput {...props} accessibilityLabel={label} multiline={multiline}
        placeholderTextColor={colors.muted}
        style={[styles.input, multiline && styles.multiline, style]} />
    </View>
  );
}

export function Panel({ children }: { children: ReactNode }) {
  return <View style={styles.panel}>{children}</View>;
}

export function ErrorNote({ message }: { message: string }) {
  return message ? <Text accessibilityRole="alert" style={styles.error}>{message}</Text> : null;
}

export function messageFrom(error: unknown) {
  return error instanceof Error ? error.message : 'The operation could not be completed.';
}

export const styles = StyleSheet.create({
  content: { gap: 18, padding: 20, paddingBottom: 36, width: '100%', maxWidth: 690, alignSelf: 'center' },
  hero: { gap: 8, marginBottom: 4 },
  heading: { fontSize: 35, lineHeight: 40, fontFamily: 'serif', color: colors.ink },
  title: { fontSize: 22, fontWeight: '600', color: colors.ink },
  subtitle: { fontSize: 17, fontWeight: '600', color: colors.ink },
  body: { fontSize: 15, lineHeight: 22, color: colors.muted },
  small: { fontSize: 13, lineHeight: 19, color: colors.muted },
  button: { borderRadius: 10, paddingHorizontal: 15, paddingVertical: 12, minHeight: 46, alignItems: 'center', justifyContent: 'center' },
  primary: { backgroundColor: colors.accent },
  secondary: { backgroundColor: colors.mint },
  faded: { opacity: 0.55 },
  buttonText: { fontWeight: '600', fontSize: 15, color: colors.ink, textAlign: 'center' },
  primaryText: { color: colors.paper },
  dangerText: { color: colors.danger },
  field: { gap: 6 },
  label: { color: colors.ink, fontSize: 14, fontWeight: '600' },
  input: { color: colors.ink, fontSize: 16, minHeight: 48, backgroundColor: colors.paper, borderRadius: 9, borderWidth: 1, borderColor: colors.line, paddingHorizontal: 12, paddingVertical: 10 },
  multiline: { minHeight: 116, textAlignVertical: 'top' },
  panel: { gap: 13, padding: 17, backgroundColor: colors.paper, borderRadius: 14, borderWidth: 1, borderColor: colors.line },
  error: { color: colors.danger, fontSize: 14, lineHeight: 21 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 9 },
});
