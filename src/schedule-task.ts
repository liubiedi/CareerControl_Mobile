import { fetch } from 'expo/fetch';
import * as BackgroundTask from 'expo-background-task';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';
import { runJobSearch } from './career-ai';
import { claimScheduledSearch, finishScheduledSearch, releaseScheduledSearch } from './schedule-store';
import type { JobMatch } from './workflow';

const taskName = 'career-control-scheduled-job-search';
const channelId = 'job-recommendations';

export async function registerScheduledSearch() {
  if (!await TaskManager.isAvailableAsync()) return false;
  await BackgroundTask.registerTaskAsync(taskName, { minimumInterval: 60 });
  return TaskManager.isTaskRegisteredAsync(taskName);
}

export async function unregisterScheduledSearch() {
  if (await TaskManager.isAvailableAsync()) await BackgroundTask.unregisterTaskAsync(taskName);
}

export async function requestSearchNotifications() {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(channelId, {
      name: 'Job recommendations', importance: Notifications.AndroidImportance.DEFAULT,
    });
  }
  return hasPermission(await Notifications.requestPermissionsAsync());
}

function hasPermission(settings: Notifications.NotificationPermissionsStatus) {
  return settings.granted || settings.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;
}

export async function runDueSearch(background: boolean) {
  const claim = await claimScheduledSearch();
  if (!claim) return;
  const controller = new AbortController();
  let expired = false;
  const expiration = background && Platform.OS === 'ios' ? BackgroundTask.addExpirationListener(() => {
    expired = true;
    controller.abort();
  }) : null;
  const timer = setTimeout(() => controller.abort(), 90_000);
  let result: { matches: JobMatch[] } | { problem: string };
  try {
    result = { matches: await runJobSearch(claim.input, fetch, controller.signal) };
  } catch (error) {
    result = { problem: controller.signal.aborted ? 'The scheduled search timed out.'
      : error instanceof Error ? error.message : 'The scheduled search could not finish.' };
  } finally {
    clearTimeout(timer);
    expiration?.remove();
  }
  if (expired) {
    await releaseScheduledSearch(claim);
    return;
  }
  const hasNewMatches = await finishScheduledSearch(claim, result);
  if (hasNewMatches && background && claim.config.notify) {
    try {
      if (hasPermission(await Notifications.getPermissionsAsync())) {
        await Notifications.scheduleNotificationAsync({
          content: { title: 'Career Control', body: 'Your next set of job recommendations is ready.' },
          trigger: Platform.OS === 'android' ? { channelId } : null,
        });
      }
    } catch {
      // Recommendations are saved even if the system cannot deliver an alert.
    }
  }
}

TaskManager.defineTask(taskName, async ({ error }) => {
  if (error) return BackgroundTask.BackgroundTaskResult.Failed;
  try {
    await runDueSearch(true);
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});
