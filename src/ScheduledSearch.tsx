import { useEffect, useState } from 'react';
import { AppState, Text, View } from 'react-native';
import { providers } from './ai';
import { careerContext } from './career-ai';
import { jobSchedule, weekdays, type JobSchedule } from './job-schedule';
import {
  deleteSchedule, readSchedule, saveSchedule, updateSchedule, type ScheduledSearchStatus,
} from './schedule-store';
import { registerScheduledSearch, requestSearchNotifications, runDueSearch, unregisterScheduledSearch } from './schedule-task';
import { Button, ErrorNote, Field, Panel, messageFrom, styles } from './ui';
import { useCareerAction } from './use-career-action';
import type { Vault } from './vault';
import type { JobConditions, JobMatch, MasterProfile } from './workflow';

const initialSchedule: JobSchedule = { days: [1], hour: 9, provider: 'openai', notify: false };

export default function ScheduledSearch({ vault, conditions, master, renderMatch, openSettings }: {
  vault: Vault;
  conditions: JobConditions;
  master: MasterProfile;
  renderMatch: (match: JobMatch, section: string) => React.JSX.Element;
  openSettings: () => void;
}) {
  const [status, setStatus] = useState<ScheduledSearchStatus | null>();
  const [config, setConfig] = useState(initialSchedule);
  const [frequency, setFrequency] = useState<1 | 2>(1);
  const [hour, setHour] = useState(String(initialSchedule.hour));
  const [refreshError, setRefreshError] = useState('');
  const [notice, setNotice] = useState('');
  const { run, busy, error } = useCareerAction();

  async function inputs(provider: JobSchedule['provider']) {
    const [model, tavily] = await Promise.all([vault.credential(provider), vault.credential('tavily')]);
    if (!model) throw Error(`Add your ${providers[provider].name} API key in Settings to run scheduled searches.`);
    if (provider === 'deepseek' && !tavily) throw Error('Add a Tavily API key in Settings to search with DeepSeek.');
    return { provider, model, searchKey: tavily?.key ?? null, conditions, profile: careerContext(master) };
  }

  useEffect(() => {
    let mounted = true;
    let checking = false;
    let initialized = false;

    async function check() {
      if (checking || AppState.currentState !== 'active') return;
      checking = true;
      try {
        const current = await readSchedule();
        if (!mounted) return;
        setStatus(current);
        if (!initialized && current) {
          setConfig(current.config);
          setFrequency(current.config.days.length === 2 ? 2 : 1);
          setHour(String(current.config.hour));
        }
        setRefreshError('');
        if (current?.paused) {
          await updateSchedule(async () => {
            if (!mounted) return;
            const latest = await readSchedule();
            if (!latest?.paused) return;
            const input = await inputs(latest.config.provider);
            if (mounted) await saveSchedule(latest.config, input);
          });
        }
        if (current && mounted) {
          if (!initialized) {
            const registered = await updateSchedule(async () => Boolean(await readSchedule()) && await registerScheduledSearch());
            if (mounted && !registered) setNotice('Scheduled searches will catch up when you open Job search on this device.');
          }
          await runDueSearch(false);
          const updated = await readSchedule();
          if (mounted) setStatus(updated);
        }
        initialized = true;
      } catch (error) {
        if (mounted) setRefreshError(messageFrom(error));
      } finally {
        checking = false;
      }
    }

    void check();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') void check();
    });
    const timer = setInterval(() => void check(), 60_000);
    return () => {
      mounted = false;
      subscription.remove();
      clearInterval(timer);
    };
  }, [vault, conditions, master]);

  function setDay(day: number) {
    setConfig(current => {
      const days = current.days.includes(day) ? current.days.filter(item => item !== day)
        : frequency === 1 ? [day] : [...current.days.slice(0, 1), day];
      return { ...current, days: days.sort((a, b) => a - b) };
    });
  }

  function handleSave() {
    return run(async signal => {
      if (!/^\d{1,2}$/.test(hour.trim())) throw Error('Enter a local hour between 0 and 23.');
      const schedule = jobSchedule.safeParse({ ...config, hour: Number(hour) });
      if (!schedule.success || schedule.data.days.length !== frequency) {
        throw Error('Choose the requested number of days and enter a local hour between 0 and 23.');
      }
      setNotice('');
      const registered = await updateSchedule(async () => {
        const input = await inputs(schedule.data.provider);
        if (signal.aborted) return false;
        await saveSchedule(schedule.data, input);
        return registerScheduledSearch();
      });
      const current = await readSchedule();
      if (signal.aborted) return;
      setStatus(current);
      setRefreshError('');
      if (!registered) setNotice('Scheduled searches will catch up when you open Job search on this device.');
      if (registered && schedule.data.notify && !await requestSearchNotifications() && !signal.aborted) {
        setNotice('Notification permission is off. Recommendations will appear here.');
      }
    });
  }

  return <>
    <Panel>
      <Text accessibilityRole="header" style={styles.subtitle}>Scheduled search</Text>
      <Text style={styles.body}>Choose when to find new matches. Your phone may run searches after the selected time. Opening Job search catches up on a missed run.</Text>
      {status && <Text style={styles.small}>{status.paused ? 'Waiting for updated job criteria or API keys.'
        : status.running ? 'Searching for scheduled matches…'
        : `Next eligible run ${new Date(status.nextAt).toLocaleString()}`}</Text>}
      {status?.lastRun && <Text style={styles.small}>Last checked {new Date(status.lastRun).toLocaleString()}</Text>}
      <View style={styles.row}>
        <Button label="Weekly" tone={frequency === 1 ? 'primary' : 'secondary'} disabled={busy} onPress={() => {
          setFrequency(1);
          setConfig(current => ({ ...current, days: current.days.slice(0, 1) }));
        }} />
        <Button label="Twice a week" tone={frequency === 2 ? 'primary' : 'secondary'} disabled={busy}
          onPress={() => setFrequency(2)} />
      </View>
      <Text style={styles.label}>Search days</Text>
      <View style={styles.row}>
        {weekdays.map((day, index) => <Button key={day} label={day} tone={config.days.includes(index) ? 'primary' : 'secondary'}
          disabled={busy} onPress={() => setDay(index)} />)}
      </View>
      <Field label="Local hour (0–23)" keyboardType="number-pad" maxLength={2} value={hour} editable={!busy} onChangeText={setHour} />
      <Text style={styles.label}>AI provider for scheduled search</Text>
      <View style={styles.row}>
        {(['openai', 'deepseek'] as const).map(provider => <Button key={provider} label={providers[provider].name} disabled={busy}
          tone={config.provider === provider ? 'primary' : 'secondary'}
          onPress={() => setConfig(current => ({ ...current, provider }))} />)}
      </View>
      <Button label={config.notify ? 'Match notifications on' : 'Match notifications off'} tone="secondary" disabled={busy}
        onPress={() => setConfig(current => ({ ...current, notify: !current.notify }))} />
      <Text style={styles.small}>Enabling creates a separate encrypted copy of your search criteria, career highlights and selected API credentials on this phone. It can run using those details while the app is locked, and provider charges may apply.</Text>
      <Button label={busy ? 'Working…' : 'Save search schedule'} disabled={busy || status === undefined} onPress={handleSave} />
      {status && <Button label="Turn off scheduled search" tone="secondary" disabled={busy} onPress={() => void run(async signal => {
        await updateSchedule(async () => {
          await deleteSchedule();
          await unregisterScheduledSearch();
        });
        if (!signal.aborted) { setStatus(null); setNotice(''); setRefreshError(''); }
      })} />}
      <ErrorNote message={error || refreshError || status?.problem || ''} />
      {(error || refreshError).startsWith('Add ') && <Button label="Open AI settings" tone="secondary" onPress={openSettings} />}
      {notice ? <Text style={styles.small}>{notice}</Text> : null}
    </Panel>
    {status?.matches && <>
      <Text accessibilityRole="header" style={styles.subtitle}>Scheduled recommendations</Text>
      {status.matches.length === 0 && <Panel><Text style={styles.body}>The latest scheduled search found no sourced matches.</Text></Panel>}
      {status.matches.map(match => renderMatch(match, 'scheduled'))}
    </>}
  </>;
}
