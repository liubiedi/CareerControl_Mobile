# Career Control Mobile user manual

Set your job conditions, build a master CV from your own CV, and search for matching jobs. Use **Opportunities** to track the roles you save and update them as your applications progress.

The full workflow, including OpenAI and DeepSeek job matching, opens under **Job search**. If your app shows only **Opportunities**, **AI adviser**, and **Settings**, ask the maintainer for a newer private build. You can use those three tabs in the meantime.

## 1. Install the app and create your workspace

1. Open the private installation link shared by the app maintainer. Sign in to Expo if prompted.
2. On Android, download and open the APK and follow the installation prompts. On iPhone, open the install link on your registered device and follow the prompts.
3. Open **Career Control**. Choose a PIN of 6 to 12 digits and enter it again under **Confirm PIN**.
4. Tap **Create workspace**. Your PIN opens a private workspace stored on this phone.

## 2. Set your job conditions

1. Open **Job search** and enter your **Target roles** and **Work locations**. For example, enter `AI adoption lead, enterprise AI advisory` and `Singapore`.
2. Add the limits that matter to you. You can specify work arrangement, usual hours per week, and travel weeks per year.
3. If you have pay requirements, enter a three-letter currency such as `SGD` and the minimum annual amounts. **Total annual compensation** is the overall pay package. **Guaranteed annual cash** is the minimum cash pay you need guaranteed.
4. Under **Other requirements and preferences**, add details such as protected weekends or roles you want to avoid.
5. Tap **Save job conditions**. The app opens **Master CV**. You can revise your requirements later with **Edit job conditions**.

## 3. Connect your AI key

Open **Settings**, find the provider you want to use, paste its API key, and tap **Save provider**. Leave **Model (optional)** blank to use the app’s default. Save keys on your own phone. Provider usage charges may apply. [OpenAI API keys](https://platform.openai.com/api-keys) · [DeepSeek API keys](https://platform.deepseek.com/api_keys)

| Task | Key to add |
| --- | --- |
| Generate a master CV from PDF or DOCX | OpenAI |
| Generate a master CV from a TXT file or pasted text | OpenAI or DeepSeek |
| Search live jobs with OpenAI | OpenAI. Add Tavily to use the shared search service. |
| Search live jobs with DeepSeek | DeepSeek and Tavily. |

To use shared search, enter the key under **Tavily web search** and tap **Save provider**. Tavily receives the search terms based on your target roles and locations. Your selected AI then ranks the public listings against your job conditions and approved career details. [Tavily dashboard](https://app.tavily.com/)

## 4. Generate and approve your master CV

1. Return to **Job search**. Tap **Choose a CV file** and select a PDF, DOCX, or TXT file up to 8 MB, or paste the contents into **Paste CV text**. The text input accepts up to 50,000 characters.
2. Select **OpenAI** for PDF or DOCX. For TXT or pasted text, select **OpenAI** or **DeepSeek**.
3. Tap **Send CV and generate master CV**. This sends the selected CV directly to the provider you chose.
4. Review **Master CV text**, the **Expertise** entries, and the **Experience** entries. Check the questions under **Check these details** if they appear. Correct any inaccurate roles, dates, skills, or achievements and remove entries you cannot support.
5. Tap **Approve and save master CV**. The approved text and structured career record are saved in your encrypted workspace. To edit them later, choose **Review master CV** in **Job search**. Use **Generate from another CV** to bring in a new source.

## 5. Search and save matching jobs

1. Open **Job search** after saving your conditions and approving your master CV.
2. Under **AI model for matching**, choose **OpenAI** or **DeepSeek**. With Tavily configured, the app uses it for either model. OpenAI uses its built-in web search when no Tavily key is saved. Builds without that selector use OpenAI’s built-in search.
3. Tap **Search matched jobs**. The search request uses your job conditions, skills, and experience highlights.
4. Read the fit summary and **Conditions to verify**. For example, an unlisted salary is something to check with the employer. Tap **Open job posting** to see the source and confirm the vacancy is still open.
5. Tap **Save to opportunities** for each role you want to track. Open **Opportunities** to see your saved roles.

## 6. Add and track opportunities yourself

You can add and edit opportunities offline. Filling fields from a job link requires an internet connection.

1. Open **Opportunities** and tap **Add opportunity**.
2. Enter a **Role title** and **Company**. If you have a public posting, paste it into **Job link** and tap **Fill from job link** to fill available blank fields. If the listing requires sign-in or the details are unavailable, enter them yourself.
3. Add any **Notes**, select a **Stage**, and tap **Save opportunity**.
4. Tap a saved role to update it. The stages are **Saved**, **Applied**, **Interview**, **Offer**, and **Closed**. Tap **Save opportunity** after changing the stage or notes.
5. Use **Search opportunities** to find saved roles by title or company.

## 7. Schedule job recommendations

1. In **Job search**, save your job conditions and approve your master CV. Scroll to **Scheduled search**.
2. Choose **Weekly** or **Twice a week**, select that many weekdays, and enter the hour in your local time. For example, enter `9` for 9:00 a.m.
3. Select **OpenAI** or **DeepSeek**. For DeepSeek, add a Tavily key in **Settings**. Enable **Match notifications** if you want a phone alert and grant notification permission when prompted.
4. Tap **Save search schedule**. The phone uses the selected APIs to find matches and provider charges may apply. The encrypted schedule stores your search criteria, career highlights and the credentials needed to run, so searches can run while Career Control is locked.
5. Review **Scheduled recommendations** under the schedule. The phone may run a search after the chosen hour. Open **Job search** to catch up when a run is due. Tap **Turn off scheduled search** to stop.

## 8. Prepare and submit an application

1. Save a matched job or add an opportunity using the employer’s HTTPS job link. Open the saved role under **Opportunities** and tap **Prepare application**.
2. Edit the CV and optional cover letter yourself, or choose OpenAI or DeepSeek and tap **Generate tailored draft**. Review every claim and the application link.
3. Tap **Save draft**, then **Approve this CV, letter and link**. If you update the materials or job link, save and approve the new version.
4. For a web form, tap **Share CV PDF** and **Share cover letter PDF** to save files to Files or Drive. Tap **Open job page to apply**, check the employer and attach the files. For an employer that accepts email, enter the address from the posting, tap **Open email draft**, review the attachments and send from your mail app.
5. To use an agent, tap **Share packet for form assistance**. You can save the approved packet to Files and attach it in Muse or a compatible agent. Sharing gives that service a copy of your CV and cover letter. Ask it to prepare the form and pause. Review the answers and destination before approving submission in the agent. [Meta Muse](https://ai.meta.com/muse/)
6. Once you have an employer confirmation, receipt, or sent email reference, return to the role. Enter it and tap **Record confirmed submission**. Career Control stores the reference and moves a saved role to **Applied**.

## 9. Use the AI adviser

1. Open **AI adviser**, or open a saved opportunity and tap **Ask AI about this role**. The shortcut starts a question using the title and company.
2. Select a configured AI provider and edit your **Question**. For example, ask what to check about on-call duties during an interview.
3. Tap **Send to OpenAI** or **Send to DeepSeek**. The answer appears in the adviser. Copy any details you want to keep into an opportunity’s **Notes**.

## 10. Lock your app and back up your data

Tap **Lock app** when you’re done. The app also locks after 30 seconds in the background. To set up biometrics, open **Settings**, tap **Enable biometric unlock**, and follow the phone’s prompts. Keep your PIN for fallback.

### Export a backup

1. Open **Settings**, scroll to **Encrypted backups**, and tap **Export backup**.
2. Enter and confirm a separate backup passphrase of at least 12 characters.
3. Tap **Create encrypted file**. Use the share sheet to save the `.ccbackup` file to Files, Google Drive, or another available destination.
4. Keep the passphrase separately. The backup includes your opportunities, application packets, confirmed submissions, conditions, master CV and career record. Your search schedule, API keys, PIN and biometric settings stay on your phone.

### Restore a backup

1. Unlock your workspace. On a new installation, create a workspace first.
2. Open **Settings** and tap **Restore backup**, then **Choose backup file**.
3. Select the `.ccbackup` file, enter its passphrase, and tap **Check backup**.
4. Confirm **Replace** only if you want the backup to replace the current opportunities and career setup. Restoring turns off your schedule. To resume recommendations, set up the schedule again in **Job search**. Add your provider keys again if you moved to a new installation.

## Troubleshooting

| If you see this | What to do |
| --- | --- |
| Job conditions cannot be saved | Enter both **Target roles** and **Work locations**. If you entered a pay minimum, complete **Pay currency**. |
| CV generation fails | Check your provider key and internet connection. For DeepSeek, upload a TXT file or paste the text. Use OpenAI for PDF or DOCX. |
| DeepSeek search asks for Tavily | Add the Tavily key in **Settings**. If the Tavily setting is missing, use OpenAI search or ask for a build that includes it. |
| A search returns **No sourced matches found** | Try a broader role or location in **Edit job conditions**, then search again. |
| A provider reports a rate or billing limit | Check that provider’s API balance or usage limits before retrying. |
| You forgot your PIN | Try configured biometrics. **Erase local workspace** resets the installation and removes its local data and keys. If you have an encrypted backup and its passphrase, you can restore the workspace after creating a new PIN. |
