import { randomUUID } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { fetch } from 'expo/fetch';
import * as MailComposer from 'expo-mail-composer';
import { printToFileAsync } from 'expo-print';
import { isAvailableAsync, shareAsync } from 'expo-sharing';
import { useEffect, useState } from 'react';
import { Alert, Linking, Text, View } from 'react-native';
import { providers, type Provider } from './ai';
import {
  applicationDraft, applicationEmail, applicationHandoff, applicationIsApproved, applicationPdfHtml,
  type ApplicationDraft, type ApplicationPacket,
} from './application';
import { generateApplication } from './career-ai';
import type { Workspace } from './database';
import type { Opportunity } from './records';
import { Button, ErrorNote, Field, Panel, styles } from './ui';
import { useCareerAction } from './use-career-action';
import type { Vault } from './vault';
import { listingUrl } from './workflow';

async function usingExportDirectory(action: (directory: Directory) => Promise<void>) {
  const directory = new Directory(Paths.cache, 'application-share', randomUUID());
  directory.create({ intermediates: true });
  try {
    await action(directory);
  } finally {
    if (directory.exists) directory.delete();
  }
}

async function createPdf(file: File, title: string, content: string) {
  const output = new File((await printToFileAsync({ html: applicationPdfHtml(title, content) })).uri);
  try {
    output.copy(file);
    return file.uri;
  } finally {
    if (output.exists) output.delete();
  }
}

async function shareApplicationFile(signal: AbortSignal, name: string, content: string, title?: string) {
  if (!await isAvailableAsync()) throw new Error('Sharing is unavailable on this device.');
  if (signal.aborted) return;
  await usingExportDirectory(async directory => {
    const file = new File(directory, name);
    if (title) {
      await createPdf(file, title, content);
    } else {
      file.create();
      file.write(content);
    }
    if (!signal.aborted) await shareAsync(file.uri, {
      mimeType: title ? 'application/pdf' : 'text/plain', dialogTitle: name,
    });
  });
}

export default function JobApplication({ role, workspace, vault, close }: {
  role: Opportunity;
  workspace: Workspace;
  vault: Vault;
  close: () => void;
}) {
  const [packet, setPacket] = useState<ApplicationPacket | null>();
  const [draft, setDraft] = useState<ApplicationDraft>({ cv: '', coverLetter: '', checks: [] });
  const [hasMaster, setHasMaster] = useState(false);
  const [provider, setProvider] = useState<Provider>('openai');
  const [email, setEmail] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [retry, setRetry] = useState(0);
  const { busy, error, run } = useCareerAction();
  const validLink = listingUrl.safeParse(role.link).success;

  useEffect(() => {
    void run(async signal => {
      const [existing, career] = await Promise.all([workspace.application(role.id), workspace.career()]);
      if (signal.aborted) return;
      setPacket(existing);
      setHasMaster(Boolean(career.master));
      setDraft(existing ? draftFrom(existing) : { cv: career.master?.masterCv ?? '', coverLetter: '', checks: [] });
    });
  }, [workspace, role.id, retry, run]);

  const current = Boolean(packet && packet.destination === role.link &&
    JSON.stringify(draft) === JSON.stringify(draftFrom(packet)));
  const approved = packet && current && applicationIsApproved(packet, packet.revision, role.link);
  const submitted = packet?.submission;

  function withApproval(action: (approved: ApplicationPacket, signal: AbortSignal) => Promise<void>) {
    if (!packet || !approved) return;
    void run(async signal => {
      const verified = await workspace.approvedApplication(role.id, packet.revision);
      if (!signal.aborted) await action(verified, signal);
    });
  }

  return (
    <>
      <View style={styles.hero}>
        <Text accessibilityRole="header" style={styles.heading}>Prepare application</Text>
        <Text style={styles.subtitle}>{role.title} · {role.company}</Text>
      </View>
      {packet === undefined ? <Panel>
        <Text style={styles.body}>{error ? 'The application could not open.' : 'Opening your application…'}</Text>
        {error && <Button label="Retry" onPress={() => setRetry(value => value + 1)} />}
      </Panel> : submitted ? <Panel>
        <Text style={styles.subtitle}>Submission recorded</Text>
        <Text style={styles.body}>{new Date(submitted.recordedAt).toLocaleString()}</Text>
        <Text selectable style={styles.body}>{submitted.reference}</Text>
        <Text selectable style={styles.small}>{packet?.destination}</Text>
        <Field label="Approved CV" multiline value={draft.cv} editable={false} />
        {draft.coverLetter ? <Field label="Approved cover letter" multiline value={draft.coverLetter} editable={false} /> : null}
      </Panel> : !validLink ? <Panel>
        <Text style={styles.body}>Save the employer’s HTTPS posting or application link on this opportunity first.</Text>
      </Panel> : <>
        <Panel>
          <Text style={styles.label}>Application starting page</Text>
          <Text selectable style={styles.body}>{role.link}</Text>
          {hasMaster && <>
            <Text style={styles.label}>AI provider for tailoring</Text>
            <View style={styles.row}>
              {(['openai', 'deepseek'] as const).map(item => <Button key={item} label={providers[item].name}
                tone={item === provider ? 'primary' : 'secondary'} disabled={busy} onPress={() => setProvider(item)} />)}
            </View>
            <Text style={styles.small}>Generate sends the reviewed master CV, career entries and opportunity notes to {providers[provider].name} using your API key. Review the draft before you approve it.</Text>
            <Button label={busy ? 'Working…' : 'Generate tailored draft'} tone="secondary" disabled={busy}
              onPress={() => void run(async signal => {
                const [credential, career] = await Promise.all([vault.credential(provider), workspace.career()]);
                if (!credential) throw new Error(`Add your ${providers[provider].name} API key in Settings to generate a draft.`);
                if (!career.master) throw new Error('Save a master CV under Job search first.');
                if (signal.aborted) return;
                const tailored = await generateApplication(provider, credential, career.master,
                  { title: role.title, company: role.company, notes: role.notes }, fetch, signal);
                if (!signal.aborted) setDraft(tailored);
              })} />
          </>}
          <Field label="Application CV" multiline value={draft.cv} maxLength={48000} editable={!busy}
            onChangeText={cv => setDraft(value => ({ ...value, cv }))} />
          <Field label="Cover letter (optional)" multiline value={draft.coverLetter} maxLength={12000} editable={!busy}
            onChangeText={coverLetter => setDraft(value => ({ ...value, coverLetter }))} />
          {draft.checks.length > 0 && <>
            <Text style={styles.label}>Review before applying</Text>
            {draft.checks.map((check, index) => <Text key={index} style={styles.small}>• {check}</Text>)}
          </>}
          {!current && <Button label="Save draft" disabled={busy || !draft.cv.trim()} onPress={() => void run(async signal => {
            const saved = await workspace.saveApplication(role.id, applicationDraft.parse(draft));
            if (!signal.aborted) {
              setPacket(saved);
              setDraft(draftFrom(saved));
            }
          })} />}
          {packet && current && !approved && <Button label="Approve this CV, letter and link" disabled={busy}
            onPress={() => void run(async signal => {
              const next = await workspace.approveApplication(role.id, packet.revision);
              if (!signal.aborted) setPacket(next);
            })} />}
        </Panel>
        {approved && <Panel>
          <Text style={styles.subtitle}>Apply on the employer’s site</Text>
          <Text style={styles.body}>Share a PDF of your approved materials to Files or Drive, then open the job page. Check the final employer and form, attach your files and submit there.</Text>
          <Button label="Share CV PDF" tone="secondary" disabled={busy} onPress={() => withApproval((current, signal) =>
            shareApplicationFile(signal, 'Application-CV.pdf', current.cv, 'Curriculum vitae'))} />
          {draft.coverLetter ? <Button label="Share cover letter PDF" tone="secondary" disabled={busy}
            onPress={() => withApproval((current, signal) => shareApplicationFile(
              signal, 'Cover-letter.pdf', current.coverLetter, 'Cover letter',
            ))} /> : null}
          <Button label="Open job page to apply" disabled={busy}
            onPress={() => withApproval(async current => { await Linking.openURL(current.destination); })} />
        </Panel>}
        {approved && <Panel>
          <Text style={styles.subtitle}>Apply by email</Text>
          <Text style={styles.body}>If the employer asks for applications by email, enter the address from its posting. You can review the attachments and send from your mail app.</Text>
          <Field label="Employer application email" value={email} onChangeText={setEmail} editable={!busy}
            keyboardType="email-address" autoCapitalize="none" autoCorrect={false} maxLength={254} />
          <Button label="Open email draft" tone="secondary" disabled={busy || !email.trim()}
            onPress={() => withApproval(async (current, signal) => {
              const recipient = applicationEmail.safeParse(email);
              if (!recipient.success) throw new Error('Enter one complete email address from the employer’s posting.');
              if (!await MailComposer.isAvailableAsync()) throw new Error('Set up a mail app on this phone to send an application by email.');
              if (signal.aborted) return;
              await usingExportDirectory(async directory => {
                const attachments = [await createPdf(new File(directory, 'Application-CV.pdf'), 'Curriculum vitae', current.cv)];
                if (current.coverLetter && !signal.aborted) {
                  attachments.push(await createPdf(new File(directory, 'Cover-letter.pdf'), 'Cover letter', current.coverLetter));
                }
                if (!signal.aborted) await MailComposer.composeAsync({
                  recipients: [recipient.data],
                  subject: `Application for ${role.title.replace(/[\r\n]+/g, ' ')}`,
                  body: current.coverLetter || 'Please find my CV attached.',
                  attachments,
                });
              });
            })} />
        </Panel>}
        {approved && <Panel>
          <Text style={styles.subtitle}>Get help with the application form</Text>
          <Text style={styles.body}>Save the approved packet to Files or share it with an agent such as Muse. Ask the agent to prepare the form and pause for your approval before it submits.</Text>
          <Button label="Share packet for form assistance" tone="secondary" disabled={busy} onPress={() => Alert.alert(
            'Share your application materials?',
            'The receiving app will get a copy of your approved CV, cover letter and job link. Choose a service you trust and review its completed form before it submits.',
            [{ text: 'Cancel', style: 'cancel' }, { text: 'Share', onPress: () => withApproval((current, signal) =>
              shareApplicationFile(signal, 'Application-packet.txt', applicationHandoff(current, role.title, role.company))) }],
          )} />
          <Button label="Open Meta Muse" tone="secondary" disabled={busy} onPress={() => void run(async () => {
            await Linking.openURL('https://ai.meta.com/muse/');
          })} />
        </Panel>}
        {approved && <Panel>
          <Text style={styles.subtitle}>Track your submitted application</Text>
          <Field label="Submission confirmation" value={confirmation} maxLength={1500} multiline editable={!busy}
            placeholder="Employer receipt, reference number, or sent email reference" onChangeText={setConfirmation} />
          <Button label="Record confirmed submission" tone="secondary" disabled={busy || !confirmation.trim()}
            onPress={() => withApproval(async (current, signal) => {
              const next = await workspace.recordSubmission(role.id, current.revision, confirmation);
              if (!signal.aborted) setPacket(next);
            })} />
        </Panel>}
      </>}
      <ErrorNote message={error} />
      <Button label="Back to opportunities" tone="secondary" disabled={busy} onPress={close} />
    </>
  );
}

function draftFrom({ cv, coverLetter, checks }: ApplicationPacket): ApplicationDraft {
  return { cv, coverLetter, checks };
}
