# AISA Sub Plan Builder: Google Apps Script setup

Teachers open the builder as a web page at a school Google link. They need no
Claude account. Every plan they create is saved to a shared Google Sheet, the
**lesson bank**, where any teacher can search it and open it again.

Setup takes about 15 minutes and is done once, by one person, usually the
person who manages the app (the "owner").

## 1. Create the project

1. In Google Drive, create a new Google Sheet named **AISA Sub Plan Lesson Bank**.
2. In that Sheet, go to **Extensions → Apps Script**.
3. Replace the contents of `Code.gs` with this folder's `Code.gs`.
4. Click **+ → HTML**, name the file `Index` (exactly that name), and paste in `Index.html`.
5. Click **Project Settings** (the gear icon). Tick **Show "appsscript.json" manifest file in editor**.
   Then open `appsscript.json` in the editor and replace its contents with this folder's `appsscript.json`.
6. Save.

## 2. Create the lesson bank

1. In the editor, choose the function **setup** from the drop-down and click **Run**.
2. Approve the permissions when Google asks.
3. The log prints the lesson bank's link. A tab named **Lessons** now exists in the Sheet.

## 3. Switch on AI writing

1. Create an API key at console.anthropic.com. Using it is pay-as-you-go: buy
   some credit and set a monthly spend limit there.
2. In Apps Script, open **Project Settings → Script properties → Add script property**:
   - Property: `ANTHROPIC_API_KEY`
   - Value: your key
3. Optional: add a property `MODEL` to use a different Claude model. Without it,
   the app uses `claude-opus-5-5`.

The key stays on Google's servers inside the script. Teachers never see it.
Without a key, the builder still works, but every plan uses the ready-made
escape-room template.

## 4. Publish the web app

1. Click **Deploy → New deployment**.
2. For **Select type**, choose **Web app**.
3. Set **Execute as** to **Me**, and **Who has access** to **Anyone within your school's domain**.
4. Click **Deploy** and copy the **Web app URL**. Share that link with teachers.

After any later change to the code, use **Deploy → Manage deployments → Edit → Version: New version**.
That way the link stays the same.

## How it works

- **Generating a lesson** takes two Claude calls: one for the plan, one for the
  slides. Each usually takes under a minute.
- **The lesson bank**: each plan is saved automatically to the **Lessons** tab,
  with its grade, topic, classes, teacher and the email of the teacher who saved it.
  "Save to lesson bank" also stores any text edits.
- **Who can change what**: any teacher can open any lesson. Only the teacher who
  saved a lesson can delete or overwrite it. When someone else saves it, the app
  saves a new copy under their name.
- **Reusing a lesson**: open it, change the date or periods in the form, then
  click **Use my schedule**.
- **Access**: only the owner needs edit access to the Sheet. Teachers reach it
  only through the web app, which runs as the owner.
