import { fetch } from 'expo/fetch';
import { useEffect, useRef, useState } from 'react';
import { Alert, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import JobApplication from './JobApplication';
import type { Vault } from './vault';
import type { Workspace } from './database';
import { fillBlankJobFields, loadJobDetails } from './job-details';
import { opportunityFields, stageLabels, stages, type Opportunity, type OpportunityFields } from './records';
import { Button, ErrorNote, Field, Panel, colors, messageFrom, styles } from './ui';

const empty: OpportunityFields = { title: '', company: '', stage: 'saved', link: '', notes: '' };

export default function Opportunities({ workspace, vault, ask, scrollToTop }: {
  workspace: Workspace;
  vault: Vault;
  scrollToTop: () => void;
  ask: (opportunity: Opportunity) => void;
}) {
  const [records, setRecords] = useState<Opportunity[]>();
  const [editing, setEditing] = useState<Opportunity | 'new'>();
  const [applying, setApplying] = useState<Opportunity>();
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');

  async function refresh() {
    setRecords(await workspace.list());
    setError('');
  }

  useEffect(() => { refresh().catch(error => setError(messageFrom(error))); }, [workspace]);

  if (applying) return <JobApplication role={applying} vault={vault} workspace={workspace} close={() => {
    setApplying(undefined);
    setEditing(undefined);
    scrollToTop();
    void refresh().catch(error => setError(messageFrom(error)));
  }} />;

  if (editing) return (
    <OpportunityEditor
      key={editing === 'new' ? 'new' : editing.id}
      opportunity={editing === 'new' ? undefined : editing}
      close={() => setEditing(undefined)}
      save={async fields => {
        await workspace.save(fields, editing === 'new' ? undefined : editing.id);
        setEditing(undefined);
        await refresh().catch(error => setError(messageFrom(error)));
      }}
      remove={async id => {
        await workspace.remove(id);
        setEditing(undefined);
        await refresh().catch(error => setError(messageFrom(error)));
      }}
      ask={ask}
      apply={role => { setApplying(role); scrollToTop(); }}
    />
  );

  const filtered = records?.filter(row =>
    `${row.title} ${row.company}`.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const counts = [
    { label: 'Open', count: records?.filter(row => row.stage !== 'closed').length },
    { label: 'Interviews', count: records?.filter(row => row.stage === 'interview').length },
    { label: 'Offers', count: records?.filter(row => row.stage === 'offer').length },
  ];

  return (
    <>
      <View style={styles.hero}>
        <Text accessibilityRole="header" style={styles.heading}>Opportunities</Text>
        <Text style={styles.body}>Track your roles, decisions and next steps.</Text>
      </View>
      {records && (
        <View style={local.stats}>
          {counts.map(item => (
            <View key={item.label} style={local.stat}>
              <Text style={local.count}>{item.count}</Text>
              <Text style={styles.small}>{item.label}</Text>
            </View>
          ))}
        </View>
      )}
      <Button label="Add opportunity" onPress={() => setEditing('new')} />
      {Boolean(records?.length) && <Field label="Search opportunities" value={query} onChangeText={setQuery} />}
      <ErrorNote message={error} />
      {error && <Button label="Reload" tone="secondary" onPress={() => refresh().catch(error => setError(messageFrom(error)))} />}
      {filtered?.map(row => (
        <Pressable key={row.id} accessibilityRole="button" onPress={() => setEditing(row)}
          accessibilityLabel={`${row.title} at ${row.company}, ${stageLabels[row.stage]}`}
          style={({ pressed }) => pressed && styles.faded}>
          <Panel>
            <View style={local.recordHeader}>
              <Text style={styles.small}>{row.company}</Text>
              <Text style={local.stage}>{stageLabels[row.stage]}</Text>
            </View>
            <Text style={styles.subtitle}>{row.title}</Text>
            {row.notes ? <Text style={styles.body} numberOfLines={2}>{row.notes}</Text> : null}
          </Panel>
        </Pressable>
      ))}
      {filtered?.length === 0 && (
        <Panel>
          <Text style={styles.subtitle}>{records?.length ? 'No matches' : 'Your list is empty'}</Text>
          <Text style={styles.body}>{records?.length ? 'Search for a different company or role.' : 'Add a role to start tracking it here.'}</Text>
        </Panel>
      )}
    </>
  );
}

function OpportunityEditor({ opportunity, save, close, remove, ask, apply }: {
  opportunity?: Opportunity;
  save: (value: OpportunityFields) => Promise<void>;
  close: () => void;
  remove: (id: string) => Promise<void>;
  ask: (opportunity: Opportunity) => void;
  apply: (opportunity: Opportunity) => void;
}) {
  const original = opportunity ? {
    title: opportunity.title, company: opportunity.company, stage: opportunity.stage,
    notes: opportunity.notes, link: opportunity.link,
  } : empty;
  const [value, setValue] = useState<OpportunityFields>(original);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [detailsStatus, setDetailsStatus] = useState<{ text: string; error?: boolean }>();
  const lookup = useRef<AbortController>(null);

  useEffect(() => () => {
    const request = lookup.current;
    lookup.current = null;
    request?.abort();
  }, []);

  async function autofill() {
    if (lookup.current) return;
    const request = new AbortController();
    lookup.current = request;
    const timer = setTimeout(() => request.abort(), 12_000);
    setLoadingDetails(true);
    setDetailsStatus(undefined);
    try {
      const details = await loadJobDetails(value.link, fetch, request.signal);
      if (lookup.current !== request) return;
      setValue(draft => fillBlankJobFields(draft, details));
      setDetailsStatus({ text: 'Review the details before saving.' });
    } catch (error) {
      if (lookup.current !== request) return;
      setDetailsStatus({
        text: request.signal.aborted ? 'The job page took too long to respond. Try again.' : messageFrom(error),
        error: true,
      });
    } finally {
      clearTimeout(timer);
      if (lookup.current === request) {
        lookup.current = null;
        setLoadingDetails(false);
      }
    }
  }

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError('');
    try { await task(); } catch (error) { setError(messageFrom(error)); }
    finally { setBusy(false); }
  }

  return (
    <>
      <Text accessibilityRole="header" style={styles.heading}>{opportunity ? 'Edit opportunity' : 'New opportunity'}</Text>
      <Panel>
        <Field label="Job link" autoCapitalize="none" autoCorrect={false} keyboardType="url" maxLength={1500}
          value={value.link} editable={!busy && !loadingDetails} placeholder="https://"
          onChangeText={link => { setValue(draft => ({ ...draft, link })); setDetailsStatus(undefined); }} />
        <Button label={loadingDetails ? 'Reading job posting…' : 'Fill from job link'} tone="secondary"
          disabled={busy || loadingDetails || !value.link.trim()} onPress={autofill} />
        {detailsStatus && (detailsStatus.error
          ? <ErrorNote message={detailsStatus.text} />
          : <Text accessibilityRole="status" style={styles.small}>{detailsStatus.text}</Text>)}
        <Field label="Role title" maxLength={180} value={value.title} onChangeText={title => setValue(draft => ({ ...draft, title }))} />
        <Field label="Company" maxLength={180} value={value.company} onChangeText={company => setValue(draft => ({ ...draft, company }))} />
        <Text style={styles.label}>Stage</Text>
        <View style={styles.row}>
          {stages.map(stage => (
            <Pressable key={stage} accessibilityRole="radio" accessibilityState={{ checked: stage === value.stage }}
              onPress={() => setValue(draft => ({ ...draft, stage }))} style={[local.stageChoice, stage === value.stage && local.selected]}>
              <Text style={[styles.label, stage === value.stage && styles.primaryText]}>{stageLabels[stage]}</Text>
            </Pressable>
          ))}
        </View>
        <Field label="Notes" multiline maxLength={8000} value={value.notes}
          onChangeText={notes => setValue(draft => ({ ...draft, notes }))} />
        <ErrorNote message={error} />
        <Button label={busy ? 'Working…' : 'Save opportunity'} disabled={busy || loadingDetails} onPress={() => run(async () => {
          const parsed = opportunityFields.safeParse(value);
          if (!parsed.success) throw new Error(parsed.error.issues[0]?.message);
          await save(parsed.data);
        })} />
        <Button label="Cancel" tone="secondary" disabled={busy} onPress={close} />
      </Panel>
      {opportunity && (
        <Panel>
          <Button label="Prepare application" disabled={busy || loadingDetails || JSON.stringify(value) !== JSON.stringify(original)}
            onPress={() => apply(opportunity)} />
          <Button label="Ask AI about this role" tone="secondary" disabled={busy || loadingDetails} onPress={() => ask(opportunity)} />
          {opportunity.link && <Button label="Open saved link" tone="secondary" disabled={busy}
            onPress={() => Linking.openURL(opportunity.link).catch(() => setError('This link could not open.'))} />}
          <Button label="Delete opportunity" tone="danger" disabled={busy || loadingDetails} onPress={() =>
            Alert.alert('Delete this opportunity?', opportunity.title, [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Delete', style: 'destructive', onPress: () => run(() => remove(opportunity.id)) },
            ])
          } />
        </Panel>
      )}
    </>
  );
}

const local = StyleSheet.create({
  stats: { flexDirection: 'row', borderRadius: 14, backgroundColor: colors.mint, paddingVertical: 16 },
  stat: { flex: 1, alignItems: 'center', gap: 3 },
  count: { fontSize: 30, lineHeight: 32, color: colors.accent, fontFamily: 'serif' },
  recordHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 5 },
  stage: { backgroundColor: colors.mint, color: colors.accent, borderRadius: 20, paddingHorizontal: 11, paddingVertical: 3, fontSize: 12 },
  stageChoice: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 11, borderRadius: 8, backgroundColor: colors.mint },
  selected: { backgroundColor: colors.accent },
});
