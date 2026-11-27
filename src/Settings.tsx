import { getDocumentAsync } from 'expo-document-picker';
import { File } from 'expo-file-system';
import { isAvailableAsync, shareAsync } from 'expo-sharing';
import { useEffect, useRef, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { providers } from './ai';
import { createBackupFile, readBackupFile } from './backup';
import { Button, ErrorNote, Field, Panel, messageFrom, styles } from './ui';
import { providerIds, type ProviderId, type Session, type Vault } from './vault';

export default function Settings({ vault, session, biometrics, refreshBiometrics, reset }: {
  vault: Vault;
  session: Session;
  biometrics: boolean;
  refreshBiometrics: () => Promise<void>;
  reset: () => void;
}) {
  const [criteria, setCriteria] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  function loadCriteria() {
    session.workspace.criteria().then(value => { setCriteria(value); setLoaded(true); })
      .catch(error => setError(messageFrom(error)));
  }
  useEffect(loadCriteria, [session]);

  async function run(action: () => Promise<void>, confirmation: string) {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      await action();
      setNotice(confirmation);
    } catch (error) {
      setError(messageFrom(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <View style={styles.hero}>
        <Text accessibilityRole="header" style={styles.heading}>Settings</Text>
        <Text style={styles.body}>Manage your search criteria, AI keys and local workspace.</Text>
      </View>
      <Panel>
        <Text accessibilityRole="header" style={styles.title}>Search criteria</Text>
        <Field label="Role preferences and boundaries" value={criteria} onChangeText={setCriteria}
          maxLength={8000} multiline editable={loaded && !busy}
          placeholder="Your preferred roles, locations and working hours" />
        <Button label="Save criteria" disabled={!loaded || busy} onPress={() =>
          run(() => session.workspace.saveCriteria(criteria), 'Search criteria saved.')
        } />
      </Panel>
      <ErrorNote message={error} />
      {notice && <Text accessibilityRole="status" style={styles.body}>{notice}</Text>}
      {providerIds.map(id => <ProviderSettings key={id} id={id} vault={vault} />)}
      <BackupSettings session={session} afterRestore={loadCriteria} />
      <Panel>
        <Text accessibilityRole="header" style={styles.title}>App lock</Text>
        <Text style={styles.body}>Your PIN unlocks this installation. You can also enable biometrics on this phone.</Text>
        <Button label={biometrics ? 'Turn off biometric unlock' : 'Enable biometric unlock'} tone="secondary"
          disabled={busy} onPress={() => run(async () => {
            await vault.setBiometrics(!biometrics, session);
            await refreshBiometrics();
          }, biometrics ? 'Biometric unlock turned off.' : 'Biometric unlock enabled.')} />
        <Button label="Erase local workspace" tone="danger" disabled={busy} onPress={reset} />
      </Panel>
    </>
  );
}

function ProviderSettings({ id, vault }: { id: ProviderId; vault: Vault }) {
  const provider = providers[id];
  const [key, setKey] = useState('');
  const [model, setModel] = useState('');
  const [saved, setSaved] = useState<boolean>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let mounted = true;
    vault.credential(id).then(entry => {
      if (mounted) { setSaved(Boolean(entry)); setModel(entry?.model ?? ''); }
    }).catch(error => { if (mounted) setError(messageFrom(error)); });
    return () => { mounted = false; };
  }, [id, vault]);

  async function update(remove: boolean) {
    setError('');
    setBusy(true);
    try {
      if (remove) {
        await vault.saveCredential(id, null);
        setModel('');
      } else {
        const current = await vault.credential(id);
        const enteredKey = key.trim() || current?.key;
        if (!enteredKey || /[^\x21-\x7e]/.test(enteredKey)) throw new Error('Enter a valid API key without spaces.');
        await vault.saveCredential(id, { key: enteredKey, model: model.trim() });
      }
      setKey('');
      setSaved(!remove);
    } catch (error) {
      setError(messageFrom(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel>
      <Text accessibilityRole="header" style={styles.title}>{provider.name}</Text>
      <Text style={styles.body}>{saved ? 'API key saved on this phone.' : 'Enter a key from your provider account.'}</Text>
      <Field label={`${provider.name} API key`} secureTextEntry autoCapitalize="none" autoCorrect={false}
        autoComplete="off" maxLength={512} value={key} onChangeText={setKey}
        placeholder={saved ? 'Enter a new key to replace the saved key' : undefined} editable={!busy} />
      <Field label="Model (optional)" value={model} onChangeText={setModel}
        autoCapitalize="none" autoCorrect={false} placeholder={provider.defaultModel} maxLength={100} editable={!busy} />
      <ErrorNote message={error} />
      <Button label={busy ? 'Working…' : 'Save provider'} disabled={busy || (!saved && !key.trim())}
        tone="secondary" onPress={() => update(false)} />
      {saved && <Button label="Remove key" tone="danger" disabled={busy} onPress={() => update(true)} />}
    </Panel>
  );
}

function BackupSettings({ session, afterRestore }: { session: Session; afterRestore: () => void }) {
  const [mode, setMode] = useState<'export' | 'restore'>();
  const [selection, setSelection] = useState<{ file: File; name: string }>();
  const active = useRef(true);
  const [passphrase, setPassphrase] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  useEffect(() => () => { if (selection?.file.exists) selection.file.delete(); }, [selection]);

  function changeMode(next?: typeof mode) {
    setMode(next);
    setPassphrase('');
    setConfirmation('');
    setSelection(undefined);
    setNotice('');
    setError('');
  }

  async function run(task: () => Promise<void>) {
    setError('');
    setNotice('');
    setBusy(true);
    try { await task(); }
    catch (error) { if (active.current) setError(messageFrom(error)); }
    finally { if (active.current) setBusy(false); }
  }

  async function chooseFile() {
    const result = await getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
    if (result.canceled) return;
    const [asset] = result.assets;
    if (!asset) return;
    const file = new File(asset.uri);
    if (!active.current) {
      if (file.exists) file.delete();
      return;
    }
    setSelection({ file, name: asset.name });
  }

  async function exportBackup() {
    if (passphrase !== confirmation) throw new Error('The backup passphrases do not match.');
    if (!await isAvailableAsync()) throw new Error('Sharing is unavailable on this phone.');
    const { file, cleanup } = await createBackupFile(await session.workspace.snapshot(), passphrase);
    try {
      if (!active.current) return;
      await shareAsync(file.uri, { dialogTitle: 'Save encrypted Career Control backup', mimeType: 'application/octet-stream', UTI: 'public.data' });
      if (active.current) changeMode();
    } finally {
      cleanup();
    }
  }

  async function restoreBackup() {
    if (!selection) return;
    const backup = await readBackupFile(selection.file, passphrase);
    if (!active.current) return;
    Alert.alert(
      'Replace this workspace?',
      `This will replace your current opportunities and criteria with ${backup.opportunities.length} opportunities and the criteria in this backup.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Replace', style: 'destructive', onPress: () => {
          if (!active.current) return;
          run(async () => {
            await session.workspace.restore(backup);
            if (!active.current) return;
            afterRestore();
            changeMode();
            setNotice('Backup restored.');
          });
        } },
      ],
      { cancelable: true },
    );
  }

  return (
    <Panel>
      <Text accessibilityRole="header" style={styles.title}>Encrypted backups</Text>
      <Text style={styles.body}>Save a password-protected file to Google Drive, Files or another app you choose. The file includes opportunities and criteria. API keys and your app PIN stay on this phone.</Text>
      {!mode ? (
        <View style={styles.row}>
          <Button label="Export backup" tone="secondary" onPress={() => changeMode('export')} />
          <Button label="Restore backup" tone="secondary" onPress={() => changeMode('restore')} />
        </View>
      ) : (
        <>
          {mode === 'restore' && (
            <Button label={selection?.name ?? 'Choose backup file'} tone="secondary" disabled={busy}
              onPress={() => run(chooseFile)} />
          )}
          <Field label="Backup passphrase" secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="off"
            value={passphrase} onChangeText={setPassphrase} maxLength={128} editable={!busy}
            placeholder={mode === 'export' ? 'Use at least 12 characters' : undefined} />
          {mode === 'export' && (
            <Field label="Confirm backup passphrase" secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="off"
              value={confirmation} onChangeText={setConfirmation} maxLength={128} editable={!busy} />
          )}
          <Button label={busy ? 'Working…' : mode === 'export' ? 'Create encrypted file' : 'Check backup'}
            disabled={busy || passphrase.length < 12 || (mode === 'restore' && !selection)}
            onPress={() => run(mode === 'export' ? exportBackup : restoreBackup)} />
          <Button label="Cancel" tone="secondary" disabled={busy} onPress={() => changeMode()} />
        </>
      )}
      <ErrorNote message={error} />
      {notice && <Text accessibilityRole="status" style={styles.body}>{notice}</Text>}
    </Panel>
  );
}
