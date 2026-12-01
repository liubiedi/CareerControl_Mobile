import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator, Alert, AppState, Image, Pressable, ScrollView, StatusBar, StyleSheet, Text, View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import Adviser from './Adviser';
import CareerSearch from './CareerSearch';
import Opportunities from './Opportunities';
import Settings from './Settings';
import { Button, ErrorNote, Field, Panel, colors, messageFrom, styles } from './ui';
import { Vault, type Session, type VaultStep } from './vault';

const backgroundLimit = 30_000;
const slowVaultStepDelay = 15_000;
type VaultStatus = Awaited<ReturnType<Vault['status']>>;
type UnlockStep = VaultStep | 'Closing the previous session';

export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar barStyle="dark-content" />
      <SafeAreaView style={local.shell}>
        <CareerControl />
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

function CareerControl() {
  const [vault, setVault] = useState<Vault>();
  const [status, setStatus] = useState<VaultStatus>();
  const [session, setSession] = useState<Session>();
  const currentSession = useRef<Session>(undefined);
  const closing = useRef<Promise<void>>(Promise.resolve());
  const appState = useRef(AppState.currentState);
  const [covered, setCovered] = useState(false);
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [unlockStep, setUnlockStep] = useState<UnlockStep>();
  const [slowVaultStep, setSlowVaultStep] = useState(false);
  const inFlight = useRef(false);

  const loadVault = useCallback(async () => {
    setError('');
    try {
      const storage = await Vault.load();
      setStatus(await storage.status());
      setVault(storage);
    } catch {
      setError('Device storage could not open. Unlock your phone and try again.');
    }
  }, []);
  useEffect(() => { void loadVault(); }, [loadVault]);

  useEffect(() => {
    if (!unlockStep) return;
    const timer = setTimeout(() => setSlowVaultStep(true), slowVaultStepDelay);
    return () => clearTimeout(timer);
  }, [unlockStep]);

  const lock = useCallback(() => {
    const opened = currentSession.current;
    if (!opened) return;
    currentSession.current = undefined;
    setSession(undefined);
    setPin('');
    setConfirmPin('');
    setError('');
    closing.current = opened.workspace.close().catch(() => {
      setError('The workspace could not close cleanly. Restart the app before unlocking.');
      throw new Error('Restart the app before unlocking.');
    });
    void closing.current.catch(() => {});
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let awayAt: number | undefined;
    const subscription = AppState.addEventListener('change', next => {
      appState.current = next;
      setCovered(next !== 'active');
      if (next === 'background' && awayAt === undefined) {
        awayAt = Date.now();
        timer = setTimeout(lock, backgroundLimit);
      }
      if (next === 'active') {
        clearTimeout(timer);
        if (awayAt !== undefined && Date.now() - awayAt >= backgroundLimit) lock();
        awayAt = undefined;
      }
    });
    return () => {
      subscription.remove();
      clearTimeout(timer);
    };
  }, [lock]);

  async function perform(task: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try { await task(); } catch (error) { setError(messageFrom(error)); }
    finally {
      inFlight.current = false;
      setUnlockStep(undefined);
      setSlowVaultStep(false);
      setBusy(false);
    }
  }

  async function unlock(method: 'pin' | 'biometrics') {
    if (!vault || !status) return;
    await perform(async () => {
      const onStep = (step: UnlockStep) => {
        setSlowVaultStep(false);
        setUnlockStep(step);
      };
      onStep('Closing the previous session');
      await closing.current;
      const creating = status.state === 'new';
      if (creating && pin !== confirmPin) throw new Error('The PINs do not match.');
      const opened = creating
        ? await vault.setup(pin, onStep)
        : method === 'pin' ? await vault.unlock(pin, onStep) : await vault.unlockWithBiometrics(onStep);
      try {
        setStatus({ state: 'locked', biometrics: opened.biometrics });
        if (appState.current === 'background') {
          onStep('Closing the previous session');
          await opened.workspace.close();
          return;
        }
        setPin('');
        setConfirmPin('');
        currentSession.current = opened;
        setSession(opened);
      } catch (error) {
        await opened.workspace.close();
        throw error;
      }
    });
  }

  function confirmReset() {
    if (!vault) return;
    Alert.alert(
      'Erase this installation?',
      'This removes your opportunities, application materials, job conditions, master CV, search schedule, PIN and API keys from this phone. Backups you exported are kept.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Erase workspace', style: 'destructive', onPress: () => {
          void perform(async () => {
            lock();
            await closing.current;
            try { await vault.reset(); }
            finally { setStatus(await vault.status()); }
          });
        } },
      ],
      { cancelable: true },
    );
  }

  return (
    <>
      <View style={local.app} accessibilityElementsHidden={covered}
        importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'}>
        {session && vault ? (
          <Unlocked vault={vault} session={session} lock={lock} reset={confirmReset}
            biometrics={Boolean(status?.biometrics)}
            refreshBiometrics={async () => { setStatus(await vault.status()); }} />
        ) : (
          <>
            <Header />
            <ScrollView automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
              {!status ? (
                error ? <Panel><ErrorNote message={error} /><Button label="Retry" onPress={loadVault} /></Panel>
                  : <ActivityIndicator color={colors.accent} accessibilityLabel="Opening device storage" />
              ) : (
                <>
                  <View style={styles.hero}>
                    <Text accessibilityRole="header" style={styles.heading}>
                      {status.state === 'new' ? 'Set up your workspace' : 'Unlock Career Control'}
                    </Text>
                    <Text style={styles.body}>
                      {status.state === 'new'
                        ? 'Choose a PIN for this installation. Your workspace starts empty and stays on this phone.'
                        : 'Your workspace is stored on this phone.'}
                    </Text>
                  </View>
                  <Panel>
                    {status.state === 'unavailable' ? (
                      <Text style={styles.body}>This installation’s credentials are unavailable. Erase the workspace to set it up again.</Text>
                    ) : (
                      <>
                        <Field label={status.state === 'new' ? 'Choose a PIN (6 to 12 digits)' : 'App PIN'}
                          value={pin} onChangeText={setPin} secureTextEntry keyboardType="number-pad"
                          autoComplete="off" maxLength={12} editable={!busy} />
                        {status.state === 'new' && (
                          <Field label="Confirm PIN" value={confirmPin} onChangeText={setConfirmPin}
                            secureTextEntry keyboardType="number-pad" autoComplete="off" maxLength={12} editable={!busy} />
                        )}
                        <Button label={busy ? unlockStep ?? 'Working…' : status.state === 'new' ? 'Create workspace' : 'Unlock'}
                          disabled={busy || pin.length < 6} onPress={() => unlock('pin')} />
                        {status.biometrics && (
                          <Button label="Unlock with biometrics" tone="secondary" disabled={busy}
                            onPress={() => unlock('biometrics')} />
                        )}
                      </>
                    )}
                    {slowVaultStep && unlockStep && (
                      <Text accessibilityRole="status" style={styles.small}>
                        {unlockStep} is taking longer than expected. If it stays on this step, fully close and reopen Career Control.
                      </Text>
                    )}
                    <ErrorNote message={error} />
                    {status.state !== 'new' && (
                      <Button label="Erase local workspace" tone="danger" disabled={busy} onPress={confirmReset} />
                    )}
                  </Panel>
                </>
              )}
            </ScrollView>
          </>
        )}
      </View>
      {covered && <View style={local.cover} />}
    </>
  );
}

const tabs = ['Job search', 'Opportunities', 'AI adviser', 'Settings'] as const;

function Unlocked({ vault, session, lock, reset, biometrics, refreshBiometrics }: {
  vault: Vault;
  session: Session;
  lock: () => void;
  reset: () => void;
  biometrics: boolean;
  refreshBiometrics: () => Promise<void>;
}) {
  const [tab, setTab] = useState<(typeof tabs)[number]>('Job search');
  const [prompt, setPrompt] = useState('');
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const scrollToTop = () => scroll.current?.scrollTo({ y: 0, animated: false });

  return (
    <>
      <Header lock={lock} />
      <ScrollView ref={scroll} key={tab} automaticallyAdjustKeyboardInsets style={local.app} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {tab === 'Job search' && (
          <CareerSearch workspace={session.workspace} vault={vault} openSettings={() => setTab('Settings')}
            scrollToTop={scrollToTop} />
        )}
        {tab === 'Opportunities' && (
          <Opportunities vault={vault} workspace={session.workspace} scrollToTop={scrollToTop} ask={opportunity => {
            setPrompt(`What questions should I ask the hiring manager about the ${opportunity.title} role at ${opportunity.company}?`);
            setTab('AI adviser');
          }} />
        )}
        {tab === 'AI adviser' && (
          <Adviser vault={vault} initialPrompt={prompt} openSettings={() => setTab('Settings')} />
        )}
        {tab === 'Settings' && (
          <Settings vault={vault} session={session} biometrics={biometrics}
            refreshBiometrics={refreshBiometrics} reset={reset} />
        )}
      </ScrollView>
      <View style={local.navigation} accessibilityRole="tablist">
        {tabs.map(item => (
          <Pressable accessibilityRole="tab" accessibilityState={{ selected: item === tab }} key={item}
            onPress={() => { if (item !== tab) setPrompt(''); setTab(item); }}
            style={[local.tab, item === tab && local.tabSelected]}>
            <Text style={local.tabText}>{item}</Text>
          </Pressable>
        ))}
      </View>
    </>
  );
}

function Header({ lock }: { lock?: () => void }) {
  return (
    <View style={local.header}>
      <View style={local.brand}>
        <Image accessible={false} source={require('../assets/icon.png')} style={local.mark} />
        <Text style={local.wordmark}>Career Control</Text>
      </View>
      {lock && <Button label="Lock app" tone="secondary" onPress={lock} />}
    </View>
  );
}

const local = StyleSheet.create({
  shell: { flex: 1, backgroundColor: colors.background },
  app: { flex: 1 },
  header: { minHeight: 65, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    gap: 9, paddingHorizontal: 18, paddingVertical: 8, backgroundColor: colors.paper,
    borderBottomColor: colors.line, borderBottomWidth: 1 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1 },
  mark: { width: 37, height: 37, borderRadius: 10 },
  wordmark: { color: colors.ink, fontSize: 19, fontWeight: '600', flexShrink: 1 },
  navigation: { flexDirection: 'row', backgroundColor: colors.paper, borderTopWidth: 1, borderTopColor: colors.line,
    gap: 6, paddingHorizontal: 10, paddingVertical: 7 },
  tab: { flex: 1, justifyContent: 'center', alignItems: 'center', minHeight: 48, paddingHorizontal: 3, borderRadius: 8 },
  tabSelected: { backgroundColor: colors.mint },
  tabText: { color: colors.ink, fontSize: 13, fontWeight: '600', textAlign: 'center' },
  cover: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: colors.background },
});
