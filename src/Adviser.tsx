import { fetch } from 'expo/fetch';
import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { askAi, providers } from './ai';
import { Button, ErrorNote, Field, Panel, messageFrom, styles } from './ui';
import { providerIds, type ProviderId, type Vault } from './vault';

export default function Adviser({ vault, initialPrompt, openSettings }: {
  vault: Vault;
  initialPrompt: string;
  openSettings: () => void;
}) {
  const [available, setAvailable] = useState<ProviderId[]>();
  const [provider, setProvider] = useState<ProviderId>('openai');
  const [question, setQuestion] = useState(initialPrompt);
  const [result, setResult] = useState<Awaited<ReturnType<typeof askAi>>>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController>(null);

  useEffect(() => {
    let mounted = true;
    Promise.all(providerIds.map(async id => await vault.credential(id) ? id : null))
      .then(entries => {
        const configured = entries.filter(id => id !== null);
        if (mounted) {
          setAvailable(configured);
          if (configured[0]) setProvider(configured[0]);
        }
      })
      .catch(error => { if (mounted) setError(messageFrom(error)); });
    return () => {
      mounted = false;
      pending.current?.abort();
    };
  }, [vault]);

  async function send() {
    const controller = new AbortController();
    pending.current = controller;
    const timer = setTimeout(() => controller.abort(), 25000);
    setBusy(true);
    setError('');
    setResult(undefined);
    try {
      const credential = await vault.credential(provider);
      if (!credential) throw new Error('Add your API key in Settings.');
      setResult(await askAi(provider, credential.key, credential.model, question, fetch, controller.signal));
    } catch (error) {
      setError(messageFrom(error));
    } finally {
      clearTimeout(timer);
      pending.current = null;
      setBusy(false);
    }
  }

  return (
    <>
      <View style={styles.hero}>
        <Text accessibilityRole="header" style={styles.heading}>AI adviser</Text>
        <Text style={styles.body}>Prepare for interviews or think through a career decision using your own API key.</Text>
      </View>
      <Panel>
        {available?.length === 0 ? (
          <>
            <Text style={styles.body}>Add an OpenAI or DeepSeek key to get started.</Text>
            <Button label="Open settings" tone="secondary" onPress={openSettings} />
          </>
        ) : (
          <View style={styles.row}>
            {available?.map(id => (
              <Button key={id} label={providers[id].name} disabled={busy}
                tone={provider === id ? 'primary' : 'secondary'} onPress={() => { setProvider(id); setResult(undefined); }} />
            ))}
          </View>
        )}
        <Field label="Question" multiline maxLength={4000} value={question} editable={!busy}
          onChangeText={setQuestion} placeholder="What should I ask the hiring manager?" />
        <Text style={styles.small}>Your phone sends this question to the provider you select. Its billing and data policies apply.</Text>
        <Button label={busy ? 'Requesting advice…' : `Send to ${providers[provider].name}`}
          disabled={busy || !available?.includes(provider) || !question.trim()} onPress={send} />
        <ErrorNote message={error} />
      </Panel>
      {result && (
        <Panel>
          <Text accessibilityRole="header" style={styles.subtitle}>Response</Text>
          <Text selectable style={styles.body}>{result.text}</Text>
          {result.tokens !== null && <Text style={styles.small}>{result.tokens.toLocaleString()} tokens reported</Text>}
          {result.truncated && <Text style={styles.small}>The response reached the output limit.</Text>}
        </Panel>
      )}
    </>
  );
}
