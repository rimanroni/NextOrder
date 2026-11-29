import React, { createContext, useCallback, useContext, useState } from 'react';
import {
  Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { colors, FONT, radius, shadows, spacing } from '@/theme';

export type DialogAction = {
  text: string;
  style?: 'default' | 'cancel' | 'destructive';
  onPress?: () => void | Promise<void>;
  submit?: (value: string) => void | Promise<void>;
};

type DialogState = {
  title: string;
  message?: string;
  actions: DialogAction[];
  input?: { placeholder?: string };
};

interface DialogContextValue {
  showAlert: (title: string, message?: string) => void;
  showConfirm: (title: string, message?: string, actions?: DialogAction[]) => void;
  showPrompt: (
    title: string,
    message: string | undefined,
    onSubmit: (value: string) => void | Promise<void>,
    options?: { placeholder?: string; confirmText?: string; initialValue?: string },
  ) => void;
}

const DialogContext = createContext<DialogContextValue | null>(null);

/** React Native Web's Alert.alert()/prompt() are no-ops, so all dialogs are in-app. */
export function DialogProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<DialogState | null>(null);
  const [input, setInput] = useState('');

  const close = useCallback(() => setState(null), []);

  const showAlert = useCallback((title: string, message?: string) => {
    setState({ title, message, actions: [{ text: 'OK' }] });
  }, []);

  const showConfirm = useCallback((title: string, message?: string, actions?: DialogAction[]) => {
    setState({
      title,
      message,
      actions: actions?.length ? actions : [{ text: 'Cancel', style: 'cancel' }, { text: 'OK' }],
    });
  }, []);

  const showPrompt = useCallback<DialogContextValue['showPrompt']>((
    title, message, onSubmit, options,
  ) => {
    setInput(options?.initialValue ?? '');
    setState({
      title,
      message,
      input: { placeholder: options?.placeholder },
      actions: [
        { text: 'Cancel', style: 'cancel' },
        { text: options?.confirmText || 'Save', submit: onSubmit },
      ],
    });
  }, []);

  const run = useCallback(async (action: DialogAction) => {
    const value = input;
    setState(null);
    try {
      if (action.submit) await action.submit(value);
      else await action.onPress?.();
    } catch (error: unknown) {
      setState({
        title: 'Could not complete that action',
        message: error instanceof Error ? error.message : 'Please try again. Your screen is still available.',
        actions: [{ text: 'OK' }],
      });
    }
  }, [input]);

  return (
    <DialogContext.Provider value={{ showAlert, showConfirm, showPrompt }}>
      {children}
      <Modal visible={!!state} transparent animationType="fade" onRequestClose={close}>
        <Pressable style={styles.overlay} onPress={close}>
          <Pressable style={styles.card} onPress={() => undefined}>
            <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              <Text style={styles.title}>{state?.title}</Text>
              {!!state?.message && <Text style={styles.message}>{state.message}</Text>}
              {!!state?.input && (
                <TextInput
                  autoFocus
                  value={input}
                  onChangeText={setInput}
                  placeholder={state.input.placeholder}
                  placeholderTextColor={colors.muted}
                  style={styles.input}
                />
              )}
              <View style={styles.actions}>
                {state?.actions.map((action, index) => (
                  <Pressable
                    key={`${action.text}-${index}`}
                    onPress={() => { void run(action); }}
                    style={[
                      styles.action,
                      action.style === 'destructive' && styles.destructive,
                      action.style === 'cancel' && styles.cancel,
                    ]}
                  >
                    <Text style={[
                      styles.actionText,
                      action.style === 'destructive' && styles.destructiveText,
                      action.style === 'cancel' && styles.cancelText,
                    ]}>
                      {action.text}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </DialogContext.Provider>
  );
}

export function useDialog(): DialogContextValue {
  const context = useContext(DialogContext);
  if (!context) throw new Error('useDialog must be used inside DialogProvider');
  return context;
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(10,30,45,0.55)', alignItems: 'center', justifyContent: 'center', padding: spacing.lg },
  card: { width: '100%', maxWidth: 380, maxHeight: '90%', backgroundColor: colors.white, borderRadius: radius.xl, overflow: 'hidden', ...shadows.lg },
  body: { padding: spacing.lg },
  title: { fontFamily: FONT.extraBold, fontSize: 16, color: colors.textStrong, textAlign: 'center' },
  message: { fontFamily: FONT.regular, fontSize: 12, color: colors.muted, lineHeight: 18, textAlign: 'center', marginTop: spacing.sm },
  input: {
    fontFamily: FONT.medium,
    fontSize: 13,
    color: colors.text,
    backgroundColor: colors.panel,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    marginTop: spacing.md,
  },
  actions: { gap: 9, marginTop: spacing.lg },
  action: { backgroundColor: colors.primary, borderRadius: radius.md, paddingVertical: 13, alignItems: 'center' },
  actionText: { fontFamily: FONT.bold, fontSize: 12, color: colors.white },
  cancel: { backgroundColor: colors.panel },
  cancelText: { color: colors.text },
  destructive: { backgroundColor: colors.dangerBg },
  destructiveText: { color: colors.danger },
});

// Keep the provider stable if the dialog is closed by a navigation change.
export default DialogProvider;
