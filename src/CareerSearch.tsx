import { fetch } from 'expo/fetch';
import { getDocumentAsync } from 'expo-document-picker';
import { File } from 'expo-file-system';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { providers, type Provider } from './ai';
import { generateMasterCv, searchMatchedJobs, searchWithTavily, type CvInput } from './career-ai';
import type { Workspace } from './database';
import { Button, ErrorNote, Field, Panel, messageFrom, styles } from './ui';
import type { Vault } from './vault';
import {
  jobConditions, masterProfile, type CareerWorkflow, type JobConditions, type JobMatch, type MasterProfile,
} from './workflow';

export default function CareerSearch({ workspace, vault, openSettings, scrollToTop }: {
  workspace: Workspace;
  vault: Vault;
  openSettings: () => void;
  scrollToTop: () => void;
}) {
  const [career, setCareer] = useState<CareerWorkflow>();
  const [legacyNotes, setLegacyNotes] = useState('');
  const [editing, setEditing] = useState<'conditions' | 'master'>();
  const [matches, setMatches] = useState<JobMatch[]>();
  const [searchModel, setSearchModel] = useState<Provider>('openai');
  const [saved, setSaved] = useState<Record<string, string>>({});
  const [reload, setReload] = useState(0);
  const { run, busy, error } = useCareerAction();
  const showStep = (step?: typeof editing) => { setEditing(step); scrollToTop(); };

  useEffect(() => {
    void run(async signal => {
      const [record, notes] = await Promise.all([workspace.career(), workspace.criteria()]);
      if (!signal.aborted) { setCareer(record); setLegacyNotes(notes); }
    });
  }, [workspace, reload, run]);

  if (!career) {
    return <Panel><Text style={styles.body}>{error ? 'Career setup could not open.' : 'Opening your career workflow…'}</Text>
      <ErrorNote message={error} />
      {error && <Button label="Retry" disabled={busy} onPress={() => setReload(value => value + 1)} />}
    </Panel>;
  }

  if (!career.conditions || editing === 'conditions') {
    return <ConditionsEditor initial={career.conditions} legacyNotes={legacyNotes} cancel={career.conditions ? () => showStep() : undefined}
      save={async conditions => {
        await workspace.saveConditions(conditions);
        setCareer(current => ({ ...current, conditions }));
        showStep();
        setMatches(undefined);
      }} />;
  }

  if (!career.master || editing === 'master') {
    return <MasterCvEditor initial={career.master} vault={vault} openSettings={openSettings}
      cancel={career.master ? () => showStep() : undefined}
      editConditions={() => showStep('conditions')} scrollToTop={scrollToTop}
      save={async master => {
        await workspace.saveMaster(master);
        setCareer(current => ({ ...current, master }));
        showStep();
        setMatches(undefined);
      }} />;
  }

  const { conditions, master } = career;
  return (
    <>
      <View style={styles.hero}>
        <Text accessibilityRole="header" style={styles.heading}>Find matched jobs</Text>
        <Text style={styles.body}>Search current vacancies using your job conditions, expertise and experience.</Text>
      </View>
      <Panel>
        <Text style={styles.subtitle}>{conditions.roles} · {conditions.location}</Text>
        <Text style={styles.body}>{master.expertise.length} expertise entries · {master.experience.length} experience entries</Text>
        <View style={styles.row}>
          <Button label="Edit job conditions" tone="secondary" disabled={busy} onPress={() => showStep('conditions')} />
          <Button label="Review master CV" tone="secondary" disabled={busy} onPress={() => showStep('master')} />
        </View>
      </Panel>
      <Panel>
        <Text style={styles.label}>AI model for matching</Text>
        <View style={styles.row}>
          {(['openai', 'deepseek'] as const).map(provider => (
            <Button key={provider} label={providers[provider].name} disabled={busy}
              tone={searchModel === provider ? 'primary' : 'secondary'} onPress={() => {
                setSearchModel(provider);
                setMatches(undefined);
              }} />
          ))}
        </View>
        <Text style={styles.body}>Your selected AI uses your job conditions and career highlights to rank listings. With a Tavily key, search sends Tavily the target roles and locations.</Text>
        <Text style={styles.small}>{searchModel === 'openai'
          ? 'OpenAI uses its built-in web search when you have no Tavily key. Search may incur provider charges.'
          : 'DeepSeek live job search requires a Tavily API key. Search may incur provider charges.'}</Text>
        <Button label={busy ? 'Working…' : 'Search matched jobs'} disabled={busy} onPress={() => run(async signal => {
          const [model, search] = await Promise.all([vault.credential(searchModel), vault.credential('tavily')]);
          if (!model) throw new Error(`Add your ${providers[searchModel].name} API key in Settings to rank job matches.`);
          if (!search && searchModel === 'deepseek') throw new Error('Add a Tavily API key in Settings to search with DeepSeek.');
          const found = search
            ? await searchWithTavily(searchModel, model, search.key, conditions, master, fetch, signal)
            : await searchMatchedJobs(model, conditions, master, fetch, signal);
          if (!signal.aborted) setMatches(found);
        })} />
        <ErrorNote message={error} />
        {error.startsWith('Add ') && <Button label="Open AI settings" tone="secondary" disabled={busy} onPress={openSettings} />}
      </Panel>
      {matches?.length === 0 && <Panel>
        <Text style={styles.subtitle}>No sourced matches found</Text>
        <Text style={styles.body}>Try widening your role or location preferences and search again.</Text>
      </Panel>}
      {matches?.map(match => (
        <Panel key={match.url}>
          <Text style={styles.small}>{[match.company, match.location].filter(Boolean).join(' · ')}</Text>
          <Text style={styles.subtitle}>{match.title}</Text>
          <Text style={styles.body}>{match.fit}</Text>
          {match.gaps.length > 0 && <>
            <Text style={styles.label}>Conditions to verify</Text>
            {match.gaps.map((gap, index) => <Text key={index} style={styles.small}>• {gap}</Text>)}
          </>}
          <Button label="Open job posting" tone="secondary" onPress={() => {
            void run(async () => { await Linking.openURL(match.url); });
          }} disabled={busy} />
          <Button label={saved[match.url] ?? 'Save to opportunities'} disabled={busy || Boolean(saved[match.url])}
            onPress={() => run(async signal => {
              const inserted = await workspace.saveMatch(match);
              if (!signal.aborted) setSaved(current => ({ ...current, [match.url]: inserted ? 'Saved' : 'Already saved' }));
            })} />
        </Panel>
      ))}
    </>
  );
}

const conditionFields = [
  ['roles', 'Target roles', 'e.g. AI adoption lead, enterprise AI advisory', 180],
  ['location', 'Work locations', 'e.g. Singapore', 180],
  ['arrangement', 'Work arrangement', 'e.g. Hybrid or remote', 180],
  ['weeklyHours', 'Maximum usual hours per week', '', 6],
  ['travelWeeks', 'Maximum travel weeks per year', '', 6],
  ['currency', 'Pay currency', 'e.g. SGD', 3],
  ['minimumTotal', 'Minimum total annual compensation', '', 12],
  ['minimumCash', 'Minimum guaranteed annual cash', '', 12],
  ['boundaries', 'Other requirements and preferences', 'e.g. Protected weekends, no operations escalation', 8000],
] as const;

type ConditionInputs = Record<keyof JobConditions, string>;
const numberFields = new Set<keyof JobConditions>(['weeklyHours', 'travelWeeks', 'minimumTotal', 'minimumCash']);

function ConditionsEditor({ initial, legacyNotes, save, cancel }: {
  initial?: JobConditions;
  legacyNotes: string;
  save: (conditions: JobConditions) => Promise<void>;
  cancel?: () => void;
}) {
  const [inputs, setInputs] = useState(() => Object.fromEntries(conditionFields.map(([name]) =>
    [name, String(initial?.[name] ?? (name === 'boundaries' ? legacyNotes : ''))])) as ConditionInputs);
  const { run, busy, error } = useCareerAction();
  const numeric = (field: keyof JobConditions) => inputs[field].trim() ? Number(inputs[field]) : null;

  return (
    <>
      <View style={styles.hero}>
        <Text accessibilityRole="header" style={styles.heading}>Your job conditions</Text>
        <Text style={styles.body}>Start with your target roles and locations. Add any limits that will determine whether a job is right for you.</Text>
      </View>
      <Panel>
        {conditionFields.map(([name, label, placeholder, maxLength]) => (
          <Field key={name} label={label} value={inputs[name]} placeholder={placeholder || undefined}
            maxLength={maxLength} multiline={name === 'boundaries'} editable={!busy}
            keyboardType={numberFields.has(name) ? 'decimal-pad' : 'default'}
            autoCapitalize={name === 'currency' ? 'characters' : 'sentences'}
            onChangeText={value => setInputs(current => ({ ...current, [name]: value }))} />
        ))}
        <ErrorNote message={error} />
        <Button label={busy ? 'Saving…' : 'Save job conditions'} disabled={busy || !inputs.roles.trim() || !inputs.location.trim()}
          onPress={() => run(async () => {
            const parsed = jobConditions.safeParse({
              ...inputs, weeklyHours: numeric('weeklyHours'), travelWeeks: numeric('travelWeeks'),
              minimumTotal: numeric('minimumTotal'), minimumCash: numeric('minimumCash'),
            });
            if (!parsed.success) {
              const issue = parsed.error.issues[0];
              const field = conditionFields.find(([name]) => name === issue?.path[0]);
              throw new Error(field ? `Check the value for ${field[1].toLowerCase()}.` : 'Check your job conditions.');
            }
            await save(parsed.data);
          })} />
        {cancel && <Button label="Cancel" tone="secondary" disabled={busy} onPress={cancel} />}
      </Panel>
    </>
  );
}

const cvMime = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  txt: 'text/plain',
};
type CvFile = { file: File; filename: string; extension: 'pdf' | 'docx' };

function MasterCvEditor({ initial, vault, save, cancel, openSettings, editConditions, scrollToTop }: {
  initial?: MasterProfile;
  vault: Vault;
  save: (profile: MasterProfile) => Promise<void>;
  cancel?: () => void;
  openSettings: () => void;
  editConditions: () => void;
  scrollToTop: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [adding, setAdding] = useState(!initial);
  const [provider, setProvider] = useState<Provider>('openai');
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState('');
  const selection = useRef<CvFile>(null);
  const { run, busy, error } = useCareerAction();

  function clearFile() {
    if (selection.current?.file.exists) selection.current.file.delete();
    selection.current = null;
  }
  useEffect(() => clearFile, []);

  function chooseFile() {
    return run(async signal => {
      const selected = await getDocumentAsync({ type: Object.values(cvMime), copyToCacheDirectory: true });
      if (selected.canceled) return;
      const asset = selected.assets[0];
      const file = new File(asset.uri);
      let keep = false;
      try {
        if (signal.aborted) return;
        if (file.size < 1 || file.size > 8 * 1024 * 1024) throw Error('Choose a CV file smaller than 8 MB.');
        const extension = asset.name.split('.').at(-1)?.toLowerCase();
        if (extension === 'txt') {
          const content = await file.text();
          if (signal.aborted) return;
          if (!content.trim() || content.length > 50000) throw Error('Choose a text CV of up to 50,000 characters.');
          clearFile();
          setText(content);
          setFileName('');
          return;
        }
        if (extension !== 'pdf' && extension !== 'docx') throw Error('Choose a PDF, DOCX or TXT file.');
        clearFile();
        selection.current = { file, filename: asset.name, extension };
        setFileName(asset.name);
        setProvider('openai');
        keep = true;
      } finally {
        if (!keep && file.exists) file.delete();
      }
    });
  }

  return (
    <>
      <View style={styles.hero}>
        <Text accessibilityRole="header" style={styles.heading}>Master CV</Text>
        <Text style={styles.body}>{adding
          ? 'Choose your CV to build a master CV and a record of your expertise and experience.'
          : 'Review the master CV and career entries before using them to find jobs.'}</Text>
      </View>
      {adding && <Panel>
        <Button label={fileName || 'Choose a CV file'} disabled={busy} tone="secondary" onPress={chooseFile} />
        {fileName
          ? <Button label="Use pasted text instead" disabled={busy} tone="secondary" onPress={() => {
            clearFile();
            setFileName('');
          }} />
          : <Field label="Paste CV text" multiline value={text} maxLength={50000} editable={!busy}
            onChangeText={setText} placeholder="Paste your CV here or choose a PDF, DOCX or TXT file" />}
        <Text style={styles.label}>AI provider</Text>
        <View style={styles.row}>
          <Button label={providers.openai.name} disabled={busy} tone={provider === 'openai' ? 'primary' : 'secondary'}
            onPress={() => setProvider('openai')} />
          <Button label={providers.deepseek.name} disabled={busy || Boolean(fileName)} tone={provider === 'deepseek' ? 'primary' : 'secondary'}
            onPress={() => setProvider('deepseek')} />
        </View>
        <Text style={styles.small}>PDF and DOCX use OpenAI. Text works with either provider. Generate sends the selected CV directly to {providers[provider].name} using your API key.</Text>
        <Button label={busy ? 'Working…' : 'Send CV and generate master CV'} disabled={busy || (!fileName && !text.trim())}
          onPress={() => run(async signal => {
            const key = await vault.credential(provider);
            if (!key) throw Error(`Add your ${providers[provider].name} API key in Settings first.`);
            let cv: CvInput = { text };
            const selected = selection.current;
            if (selected) {
              cv = { filename: selected.filename, fileData: `data:${cvMime[selected.extension]};base64,${await selected.file.base64()}` };
            }
            if (signal.aborted) return;
            const profile = await generateMasterCv(provider, key, cv, fetch, signal);
            if (signal.aborted) return;
            setDraft(profile);
            setText('');
            clearFile();
            setFileName('');
            setAdding(false);
            scrollToTop();
          })} />
        <Button label="Open AI settings" tone="secondary" disabled={busy} onPress={openSettings} />
      </Panel>}
      {!adding && draft && <>
        <ProfileFields draft={draft} update={setDraft} editable={!busy} />
        <Button label={busy ? 'Saving…' : 'Approve and save master CV'} disabled={busy}
          onPress={() => run(async () => {
            const result = masterProfile.safeParse({
              ...draft, experience: draft.experience.map(entry => ({
                ...entry, highlights: entry.highlights.filter(line => line.trim()),
              })),
            });
            if (!result.success) throw Error('Complete the master CV and career entries before saving.');
            await save(result.data);
          })} />
        <Button label="Generate from another CV" tone="secondary" disabled={busy} onPress={() => { setAdding(true); scrollToTop(); }} />
      </>}
      <ErrorNote message={error} />
      {adding && draft && <Button label="Return to CV review" tone="secondary" disabled={busy} onPress={() => { setAdding(false); scrollToTop(); }} />}
      <Button label={cancel ? 'Cancel' : 'Edit job conditions'} tone="secondary" disabled={busy}
        onPress={cancel ?? editConditions} />
    </>
  );
}

function ProfileFields({ draft, update, editable }: {
  draft: MasterProfile;
  update: (value: MasterProfile) => void;
  editable: boolean;
}) {
  return <>
    <Panel>
      <Field label="Master CV text" multiline maxLength={48000} value={draft.masterCv} editable={editable}
        onChangeText={masterCv => update({ ...draft, masterCv })} />
      {draft.questions.length > 0 && <>
        <Text style={styles.label}>Check these details</Text>
        {draft.questions.map((question, index) => <Text key={index} style={styles.small}>• {question}</Text>)}
      </>}
    </Panel>
    {draft.expertise.length > 0 && <Text accessibilityRole="header" style={styles.subtitle}>Expertise</Text>}
    {draft.expertise.map((entry, index) => {
      const change = (next: typeof entry) => update({ ...draft,
        expertise: draft.expertise.map((item, position) => position === index ? next : item) });
      return <Panel key={index}>
        <Field label="Skill" value={entry.skill} maxLength={180} editable={editable}
          onChangeText={skill => change({ ...entry, skill })} />
        <Field label="Source evidence" value={entry.evidence} maxLength={800} editable={editable} multiline
          onChangeText={evidence => change({ ...entry, evidence })} />
        <Button label="Remove expertise entry" tone="secondary" disabled={!editable}
          onPress={() => update({ ...draft, expertise: draft.expertise.filter((_, position) => position !== index) })} />
      </Panel>;
    })}
    {draft.experience.length > 0 && <Text accessibilityRole="header" style={styles.subtitle}>Experience</Text>}
    {draft.experience.map((entry, index) => {
      const change = (next: typeof entry) => update({ ...draft,
        experience: draft.experience.map((item, position) => position === index ? next : item) });
      return <Panel key={index}>
        <Field label="Role" value={entry.role} maxLength={180} editable={editable}
          onChangeText={role => change({ ...entry, role })} />
        <Field label="Employer" value={entry.employer} maxLength={180} editable={editable}
          onChangeText={employer => change({ ...entry, employer })} />
        <Field label="Period" value={entry.period} maxLength={180} editable={editable}
          onChangeText={period => change({ ...entry, period })} />
        <Field label="Highlights (one per line)" multiline value={entry.highlights.join('\n')}
          maxLength={12820} editable={editable} onChangeText={highlights => change({ ...entry, highlights: highlights.split('\n') })} />
        <Button label="Remove experience entry" tone="secondary" disabled={!editable}
          onPress={() => update({ ...draft, experience: draft.experience.filter((_, position) => position !== index) })} />
      </Panel>;
    })}
  </>;
}

function useCareerAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const current = useRef<AbortController>(null);

  useEffect(() => () => {
    const request = current.current;
    current.current = null;
    request?.abort();
  }, []);

  const run = useCallback(async (action: (signal: AbortSignal) => Promise<void>) => {
    if (current.current) return;
    const request = new AbortController();
    current.current = request;
    const timer = setTimeout(() => request.abort(), 120000);
    setBusy(true);
    setError('');
    try { await action(request.signal); }
    catch (error) {
      if (current.current === request) setError(request.signal.aborted ? 'The request timed out. Try again.' : messageFrom(error));
    } finally {
      clearTimeout(timer);
      if (current.current === request) { current.current = null; setBusy(false); }
    }
  }, []);

  return { run, busy, error };
}
