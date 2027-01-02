// Help's articles. Generated from the app's App/Help/Help.md by Tools/update-website-help.py; don't edit.

export const helpTopics = [
 {
  "title": "Quick Start",
  "articles": [
   {
    "id": "quick-admin",
    "title": "Quick Start for District Admins",
    "admin": true,
    "body": [
     "You'll set up your district's people and data, and keep them current.",
     "### Your first steps",
     "+ **Upload your teachers.** On **Data Imports**, under **Manage**, add the Teacher Roster, then Teacher Tiers if your district uses them.",
     "+ **Set the School Calendar.** In **District Settings**, enter the first day of school, holidays, and PM Routines.",
     "+ **Add people.** On **People**, give each person a role, or upload a list of everyone.",
     "+ **Tell them.** First send your IT staff **Copy Note for IT** from People, so sign-in codes arrive. Then open each person, choose **Copy Welcome Email**, and send it from your own email.",
     "@if !entry: + **Upload your observations.** Use **Data Imports** again. Each file should be a full copy, not only what's new.",
     "+ **Check the data.** **Data Quality** lists names, campuses, and action steps that need a look.",
     "### Good to know",
     "- **Get Started** on At a Glance checks off most of these as you finish them.",
     "@if entry: - Only people with the **Observer** role can enter observations.",
     "- Mistakes can be undone: look for **Upload History** and **Recently Deleted** on Data Imports.",
     "- The other Quick Start pages are for your observers, leaders, and teachers. Print one for a staff meeting."
    ]
   },
   {
    "id": "quick-observer",
    "title": "Quick Start for Observers",
    "admin": false,
    "body": [
     "@if entry: You'll use Observation Hub to record classroom visits and share them with teachers.",
     "@if !entry: Your district uploads its observations. You'll use Observation Hub to see the ones you did.",
     "### Your first steps",
     "+ **See who's due.** **This Week** lists teachers due a visit and anything you have waiting.",
     "@if entry: + **Enter an observation.** Open **Observations** and choose **New Observation**. Pick the teacher, then answer every look-for: 1–4 or N/A. It saves as you go.",
     "@if entry: + **Submit it.** It now counts on the dashboards, but the teacher can't see it yet.",
     "@if entry: + **Release to Teacher.** The teacher can now see the scores, action step, praise, and area of growth. It can't be changed after this.",
     "@if !entry: + **Find your observations.** Open **Observations** and choose **Mine**.",
     "@if madeCycles: + **Follow up.** After you give an action step, give the teacher feedback, then visit again. Record both in **Feedback Cycles**.",
     "@if cycles !madeCycles: + **Check your follow-ups.** **Feedback Cycles** shows your district's tracker sheet.",
     "+ **See your own numbers.** Your profile, under **Profiles**, shows your visits and scores over time.",
     "### Good to know",
     "@if entry: - Submitting doesn't show an observation to the teacher. Releasing does.",
     "@if entry: - Teachers never see your **Observation Notes**.",
     "@if entry: - Leave students' names out of everything you write.",
     "- New to a term? See **Words to Know** in Help."
    ]
   },
   {
    "id": "quick-leader",
    "title": "Quick Start for Campus and District Leaders",
    "admin": false,
    "body": [
     "You'll use Observation Hub to see how observations are going and where teachers need support.",
     "### Your first steps",
     "+ **See where things stand.** **At a Glance** has a card for each page. Click one to open its page.",
     "@if thisWeek: + **Plan visits.** **This Week** lists teachers who are due one.",
     "@if coverage: + **See who's been missed.** **Coverage** shows which teachers haven't been observed.",
     "+ **Find what to work on.** **Look-Fors** shows the strongest and weakest areas.",
     "@if teachers: + **Look up a teacher.** **Teacher Profile** shows their scores, action steps, and what followed.",
     "@if madeCycles: + **Clear what's waiting.** **Action Required**, at the top of **Feedback Cycles**, lists feedback and follow-ups still to do.",
     "@if cycles !madeCycles: + **Check follow-ups.** **Feedback Cycles** shows your district's tracker sheet.",
     "### Good to know",
     "- **Showing**, near the top of many pages, sets the dates the numbers cover.",
     "- Use the filters to narrow a page to one campus, observer, or group of teachers.",
     "@if entry thisWeek: - To enter observations yourself, you also need the **Observer** role. Ask your district's admin.",
     "- New to a term? See **Words to Know** in Help."
    ]
   },
   {
    "id": "quick-teacher",
    "title": "Quick Start for Teachers",
    "admin": false,
    "body": [
     "You'll use Observation Hub to read your classroom observations once they're released to you.",
     "### Your first steps",
     "+ **Open Observations.** Yours are listed there, newest first. If it's empty, none has been released to you yet.",
     "@if entry: + **Read one.** Click it to see your score on each look-for, praise, an area of growth, and your next action step.",
     "@if !entry: + **Read one.** Click it to see your score on each look-for and any action step.",
     "@if evaluations: + **Read your T-TESS evaluations.** They're listed the same way on **Evaluations**.",
     "+ **See how you're growing.** **Teacher Profile** shows your scores over time.",
     "+ **Check your Inbox.** A message waits there when an observation is released to you. Nothing is emailed.",
     "### Good to know",
     "- You see an observation only after it's released.",
     "- Your observer can see that you've opened it.",
     "- Look-fors are scored 1 to 4. An average of 3 or higher is **High Quality**."
    ]
   }
  ]
 },
 {
  "title": "Getting Started",
  "articles": [
   {
    "id": "welcome",
    "title": "Welcome to Observation Hub",
    "admin": false,
    "body": [
     "Observation Hub brings your district's classroom observations, T-TESS evaluations, and feedback cycles together in one place.",
     "### Find your way around",
     "- **Observe:** what to do next (This Week), your messages (Inbox), and lists of observations and evaluations.",
     "- **Overview:** At a Glance and the Leader Board.",
     "- **Profiles:** one campus, observer, or teacher at a time.",
     "- **Observation Data:** Trends, Look-Fors, the Data Table, Document Status, Action Steps, and Feedback Cycles.",
     "- **Teachers & Observers:** Coverage, Teacher Growth, and Observer Calibration.",
     "- **T-TESS Data:** the same kinds of pages for T-TESS evaluations.",
     "- **Manage:** for district admins (data, people, and the district's settings).",
     "Your roles decide which pages and data you see, so your sidebar may be shorter than this.",
     "### Good to know",
     "- Click a section's heading to fold or open it. **Manage** starts folded.",
     "- On a phone, open the pages with **☰ Menu**. On a wide screen, the button beside Observation Hub shrinks the sidebar to icons.",
     "- New to a term? See **Words to Know**."
    ]
   },
   {
    "id": "words",
    "title": "Words to Know",
    "admin": false,
    "body": [
     "### Observations",
     "- **Observation:** a classroom visit scored on the look-fors.",
     "- **Look-for:** one thing an observer looks for, such as Routines or Responding. Each is scored 1 to 4, or N/A.",
     "- **High Quality:** an observation whose average is 3 or higher.",
     "- **Action step:** the one next thing a teacher is asked to work on.",
     "- **Praise and Area of Growth:** comments for the teacher. **Observation Notes** are private.",
     "### From draft to teacher",
     "- **Draft:** saved but not finished. It counts nowhere.",
     "- **Submit:** finishes the observation, so it counts on the dashboards. The teacher can't see it yet.",
     "- **Release to Teacher:** lets the teacher see it. After that it can't be changed.",
     "- **Viewed:** the teacher has opened it.",
     "### Feedback",
     "- **Feedback cycle:** what happens after an action step is given: feedback to the teacher, then a follow-up visit.",
     "- **Follow-Up By:** the person who will do the follow-up.",
     "- **Delayed:** feedback or the follow-up has taken longer than your district allows.",
     "### T-TESS",
     "- **T-TESS evaluation:** a formal appraisal, rated from 1 (Improvement Needed) to 5 (Distinguished).",
     "- **Dimension and domain:** each T-TESS rating is for one dimension, and dimensions are grouped into domains.",
     "- **Proficient or Above:** an evaluation whose average rating is 3 or higher.",
     "### Dates and groups",
     "- **PM Routine:** Performance Management Routine, a stretch of the school year your district sets on its School Calendar.",
     "- **School days:** weekdays, without the district's holidays and breaks.",
     "- **Showing:** the dates a page's numbers cover.",
     "- **Tier:** a support level the district gives a teacher. Teachers never see their own.",
     "- **TIA:** Teacher Incentive Allotment, a state designation.",
     "- **DOI:** District of Innovation, used here for teachers the district lists under it.",
     "- **Caseload:** the chosen teachers a coach or campus user works with.",
     "- **Coverage:** the share of teachers who have been observed."
    ]
   },
   {
    "id": "first-steps",
    "title": "Setting Up a District",
    "admin": true,
    "body": [
     "**Get Started** on At a Glance lists the steps and checks each one off when it's done.",
     "- Upload the **Teacher Roster** and **Teacher Tiers** on Data Imports.",
     "- Send your IT staff the message from **Copy Note for IT** on **People**, so sign-in codes aren't blocked.",
     "- Add people on **People**. They aren't sent an invitation, so open each person and choose **Copy Welcome Email**.",
     "- Fill in the **School Calendar**, campus leaders, and visit targets.",
     "- Look over **Data Quality**.",
     "If your district uploads its observations instead of entering them here, importing them is a step too."
    ]
   },
   {
    "id": "glance",
    "title": "At a Glance",
    "admin": false,
    "body": [
     "Each card shows one page's headline number. Click a card to open that page on the same dates.",
     "- **Work still to do**, such as feedback cycles waiting and documents not released, always counts everything up to today.",
     "- **T-TESS cards** use the latest week, month, or PM Routine with evaluations, and say which when it's a different one.",
     "- Turn on your **weekly goal** in Settings to see it here."
    ]
   },
   {
    "id": "filters",
    "title": "Filtering",
    "admin": false,
    "body": [
     "Filters stay on as you move from page to page.",
     "- **Campus**, **Observer**, and **Teacher** are always shown. The rest are under **More Filters**.",
     "- Every filter starts with everything checked. Uncheck what you don't want.",
     "- Click a bar, slice, or table row to filter by it. Click it again to undo.",
     "- **Clear Filters** resets everything except campuses you've hidden in Settings.",
     "- **Some Data Hidden**, under the filters, lists settings that leave data out of every page, such as Hide Unscored."
    ]
   },
   {
    "id": "periods",
    "title": "Choosing Dates with Showing",
    "admin": false,
    "body": [
     "**Showing** sets the dates a page's numbers cover: the latest **Week**, **Month**, or **PM Routine** with data, or **All Dates**. Your choice follows you from page to page.",
     "### What doesn't change",
     "- Charts over time show every date in the filters.",
     "- Work still to do counts everything up to today.",
     "- Cards that need history say **Every date in the filters**.",
     "### Dates in the filters",
     "Choosing dates in the filters switches Showing to All Dates, so you see all of them. Clearing them switches back.",
     "### Other Dates",
     "Two pages have extra choices beside Showing, and remember yours. They're turned off while the filters have dates.",
     "- **Coverage:** Last 30 Days and This School Year.",
     "- **Leader Board:** Last Week (Monday–Sunday) and Last Month, the ones before this one."
    ]
   },
   {
    "id": "saved-views",
    "title": "Saved Views",
    "admin": false,
    "body": [
     "The bookmark button saves a page with its filters, dates, Showing, and grouping, so you can open it again in one click. Rename or delete saved views there too.",
     "They're in your account, so they're on any computer you sign in on, and only you see them. The app keeps its own."
    ]
   },
   {
    "id": "export",
    "title": "Printing, Exporting, and Copying",
    "admin": false,
    "body": [
     "- **Export PDF** (the page icon) opens the print window. Choose **Save as PDF** there to keep a copy.",
     "- **Export CSV** on a table saves every row as a file Excel opens.",
     "- **Copy as Image** on a card puts a picture of it on the clipboard for an email or slides.",
     "- **Settings › Profile Reports** prints every profile you can open as one PDF.",
     "Profile PDFs say **Confidential** on every page, since they can include T-TESS ratings."
    ]
   }
  ]
 },
 {
  "title": "Observing",
  "articles": [
   {
    "id": "this-week",
    "title": "This Week",
    "admin": false,
    "body": [
     "This Week is your to-do list: teachers due a visit, your open follow-ups, your drafts, and observations waiting to be released. Teachers and regional users don't have it.",
     "### Visits Due",
     "- It lists teachers who are **Overdue** or **Due This Week**, most overdue first. **Show On Schedule** adds everyone else.",
     "- Any observation or T-TESS evaluation counts as a visit, whoever did it. Drafts don't.",
     "- The next visit is counted in school days from the last one, so breaks push it back. A teacher not visited yet this year is counted from the first day of school.",
     "- Your district's admins set how often. Teachers never see their targets.",
     "Observers can click a teacher to start an observation."
    ]
   },
   {
    "id": "entering-observations",
    "title": "Entering an Observation",
    "admin": false,
    "body": [
     "People with the **Observer** role can enter observations.",
     "- Open **Observe › Observations** and choose **New Observation**.",
     "- Choose the teacher. The form, grade, and subject fill in from their latest observation.",
     "- Look over **Previous Action Steps**. If this visit follows up on one of yours, turn on its follow-up switch.",
     "- Answer every look-for: **1–4** or **N/A**. The companion guide describes each score.",
     "- Choose one **next action step** if there is one, or write your own.",
     "- Add **Praise** and **Area of Growth** for the teacher, and private **Observation Notes** for yourself.",
     "- Choose **Submit**, then **Release to Teacher** when you're ready for them to see it.",
     "Drafts save as you go. Leave students' names out of everything you write."
    ]
   },
   {
    "id": "submit-release",
    "title": "Submit and Release",
    "admin": false,
    "body": [
     "Submitting and releasing are two separate steps.",
     "### Submit",
     "The observation counts on the dashboards. You can still change it, and the teacher can't see it.",
     "### Release to Teacher",
     "The teacher sees the scores, action step, praise, and area of growth, and it can't be changed anymore. They never see Observation Notes.",
     "You're offered Release right after you submit. To do it later, open the observation: the button is at the top. You'll then be asked whether you've given the feedback.",
     "District admins can release any observation, including an imported one marked Not Viewable, and can delete one. Observers can delete their own until it's released."
    ]
   },
   {
    "id": "observations-list",
    "title": "Finding Observations and Evaluations",
    "admin": false,
    "body": [
     "**Observe › Observations** lists every observation you can see, newest first. **Observe › Evaluations** does the same for T-TESS.",
     "- **Mine:** ones you did, with your drafts.",
     "- **My Campus:** for campus users and coaches.",
     "- **My Follow-Ups:** feedback cycles assigned to you that are still open.",
     "- **Not Released** and **Delayed:** work still waiting.",
     "- **Your Classroom:** for teachers.",
     "Search by teacher, campus, observer, or action step, and click a row to open it."
    ]
   },
   {
    "id": "feedback-cycles",
    "title": "Feedback Cycles",
    "admin": false,
    "body": [
     "Every observation with a next action step starts a feedback cycle. It goes to the **Follow-Up By** person, or to the observer if nobody was chosen. Choosing **None** starts no cycle.",
     "### Finishing one",
     "- Give the teacher feedback and record the date and how: **In Person** or **By Email**.",
     "- Visit again and choose that observation as the follow-up, or just enter the date.",
     "Open a cycle from **Action Required** at the top of Feedback Cycles, or from the observation. You can also give it to someone else there. Its notes are private.",
     "### What the statuses mean",
     "- **In Progress:** waiting for feedback. **Feedback Delayed:** it's late.",
     "- **Assigned:** feedback given, waiting for the follow-up. **Follow-Up Delayed:** it's late.",
     "- **Complete:** both are done.",
     "Late means more than 2 school days, unless your district chose another number.",
     "### If your district uploads its cycles",
     "Feedback Cycles shows the district's tracker sheet to look at. Make changes in the sheet."
    ]
   },
   {
    "id": "inbox",
    "title": "Inbox",
    "admin": false,
    "body": [
     "Messages wait in your Inbox. Nothing is emailed to you.",
     "- **Teachers** hear when an observation is released to them.",
     "- **Observers and coaches** hear when someone assigns them a follow-up, and once when a cycle is running late.",
     "- **District admins** hear when an unusual amount of data is deleted or changed.",
     "### Reminders",
     "- **Weekly Goal:** on Thursday afternoons, when you're below your goal.",
     "- **Unreleased Observations:** when one of yours has waited more than 5 school days.",
     "Turn either one off in **Settings › Inbox**."
    ]
   }
  ]
 },
 {
  "title": "Dashboards",
  "articles": [
   {
    "id": "trends",
    "title": "Trends",
    "admin": false,
    "body": [
     "Trends starts with the main numbers for the dates in Showing, each with its change from the period before.",
     "- **Over time:** observations, averages, High Quality, and % With Action Step. The dashed line at 3 is High Quality.",
     "- **This School Year vs. Last** lines the two years up by school days.",
     "- **Metrics by…** compares campuses, observers, and other groups. Choose which with **Group By**.",
     "Averages leave out N/A and blanks. Changes are worked out before rounding, so one can differ by 0.01 from the numbers you see."
    ]
   },
   {
    "id": "look-fors",
    "title": "Look-Fors",
    "admin": false,
    "body": [
     "See which look-fors are strongest and which need work.",
     "- **Score Mix by Group** shows the share of 1s through 4s for each campus, observer, grade, and more.",
     "- **Teachers by Average** counts each teacher once, so those observed most often don't outweigh the rest.",
     "- **By Time of Day** shows scores by the hour observations began."
    ]
   },
   {
    "id": "data-table",
    "title": "Data Table",
    "admin": false,
    "body": [
     "The Data Table is a grid you can set up your way.",
     "- **Rows:** one per group, every week (or month, or PM Routine), or each observation.",
     "- **Columns:** choose which ones show, and their order.",
     "- **Formatting:** add a heatmap or color rules. In the score colors, blue is 3 and up, orange is 2s, and red is below 2.",
     "- **Compare with Previous Period** puts the last period beside this one.",
     "Click a column's heading to sort by it. Names stay in place while you scroll sideways."
    ]
   },
   {
    "id": "document-status",
    "title": "Document Status",
    "admin": false,
    "body": [
     "Document Status shows whether observations reached teachers.",
     "- **Not Released:** the teacher can't see it yet.",
     "- **Released, Not Viewed:** the teacher hasn't opened it.",
     "- **Viewed:** the teacher opened it here, or the imported file says so.",
     "**Viewed Within 2 Days** is the share of viewed observations opened within 2 school days. **Not Released by Observer** shows who has some waiting, and for how long."
    ]
   },
   {
    "id": "action-steps",
    "title": "Action Steps",
    "admin": false,
    "body": [
     "See which action steps teachers were given, by phase and category, and what happened next.",
     "### Did the Action Step Work?",
     "This compares the teacher's scores when the step was given with their scores at the follow-up.",
     "- **Typical:** how much scores usually change with no step. Low scores tend to rise on their own.",
     "- **Beyond Typical:** the change after the step, minus Typical. Above 0 is more growth than usual.",
     "- **Held:** the share still higher at the visit after that.",
     "### Same Step Again and Again",
     "Teachers given the same step 3 or more times without their scores rising. It may be time for a different step or more support."
    ]
   },
   {
    "id": "cycle-dashboards",
    "title": "Feedback Cycle Reports",
    "admin": false,
    "body": [
     "Below Action Required, Feedback Cycles shows how the whole group is doing.",
     "- **Waiting on Feedback or Follow-Up** lists what's open, as of today.",
     "- **How Feedback Was Given** shows the share given in person, by observer and by campus. Dates from an import are Not Recorded.",
     "- **By Day and Time** shows when those observations happened. Click a day to filter to it."
    ]
   },
   {
    "id": "leader-board",
    "title": "Leader Board",
    "admin": false,
    "body": [
     "The Leader Board ranks campuses by their leaders' observations. Only the dates in Showing (or Other Dates) count.",
     "### The goal",
     "Each leader's goal is the weekly goal, adjusted for the school days in those dates and rounded up. With a goal of 8 and 14 school days, it's 23. A half-time leader's goal is half.",
     "### What counts",
     "- Observations count. T-TESS evaluations are shown beside them, but don't count toward the goal.",
     "- An observation counts only at the campus where it happened.",
     "- Tied campuses share a rank.",
     "Some people see ranks without other campuses' numbers. Your district decides."
    ]
   },
   {
    "id": "profiles",
    "title": "Profiles",
    "admin": false,
    "body": [
     "A profile shows everything about one campus, observer, or teacher: observations first, then T-TESS.",
     "- Only the dates in the filters apply. **Charts By** sets how the charts are grouped.",
     "- The small ▼ on a bar marks the comparison, such as the rest of the district. It appears only when there are enough others to compare fairly.",
     "- Observers usually see only their own, called **My Profile**.",
     "- Teachers see only their own, without their tier or anything not released.",
     "**Observations and T-TESS** on a Teacher Profile sets the two side by side. **Close** means one is too near its bar to call it a disagreement."
    ]
   },
   {
    "id": "coverage",
    "title": "Coverage",
    "admin": false,
    "body": [
     "Coverage shows who hasn't been observed in the dates you choose. It opens on **Last 30 Days**; change that with Showing or Other Dates.",
     "- With a Teacher Roster, it counts everyone on it that you can see. Without one, it counts only teachers who have been observed.",
     "- **Visit Frequency** covers every date: how often each teacher is visited, and how long it's been.",
     "- Switch to **T-TESS** to see who hasn't been evaluated. That opens on This School Year."
    ]
   },
   {
    "id": "growth-calibration",
    "title": "Teacher Growth and Observer Calibration",
    "admin": false,
    "body": [
     "District admins have these pages, and can turn them on for others.",
     "### Teacher Growth",
     "It compares each teacher's latest period with the one before. **Trending Down** means lower two periods in a row. Use **Compare By** to choose weeks, months, or PM Routines.",
     "### Observer Calibration",
     "It compares each observer's average with everyone's. A big difference can mean someone scores more strictly or generously, or simply visits different classrooms. Use it to plan training together, not to judge observers."
    ]
   },
   {
    "id": "ttess",
    "title": "T-TESS Pages",
    "admin": false,
    "body": [
     "T-TESS Trends, Dimensions, Data Table, and Document Status work like the observation pages, with ratings from 1 (Improvement Needed) to 5 (Distinguished).",
     "- **% Proficient or Above** is the share of evaluations averaging 3 or higher.",
     "- Showing uses the latest week, month, or PM Routine **with evaluations**, which can be earlier than for observations.",
     "Evaluations come from uploads; they aren't entered here."
    ]
   }
  ]
 },
 {
  "title": "Managing a District",
  "articles": [
   {
    "id": "imports",
    "title": "Uploading Observations",
    "admin": true,
    "body": [
     "Open **Data Imports** and upload your exports under **Observation and T-TESS Exports**. Pick several files at once if you like.",
     "- **Each upload is a full copy.** New observations are added, changed ones are updated, and missing ones are removed.",
     "- If a lot would be removed, you're asked first. The export may have been filtered.",
     "- Removed observations wait under **Removed Observations**, where you can restore them.",
     "- Releases and teachers' views recorded here are kept.",
     "To replace one form's observations, export the whole year each time, not just the latest week."
    ]
   },
   {
    "id": "match-columns",
    "title": "Files in Another Layout",
    "admin": true,
    "body": [
     "A file that isn't recognized opens **Match Columns**, with best guesses filled in.",
     "- Choose which column holds the date, teacher, observer, campus, and each look-for.",
     "- Check the preview, then save. Later files of the same kind are read by themselves.",
     "- Saved matches are listed on Data Imports, with **Edit…** and **Remove**.",
     "Without an employee ID, teachers are found on the roster by name, so upload the roster first.",
     "T-TESS evaluations in another layout are uploaded in the app for now."
    ]
   },
   {
    "id": "lookups",
    "title": "Rosters, Tiers, and Teacher Lists",
    "admin": true,
    "body": [
     "Each upload replaces the whole list for everyone in the district.",
     "- **Teacher Roster:** campus, employee ID or email, and name if you have it. Coverage counts everyone on it.",
     "- **Teacher Tiers:** employee ID and a column for each date tiers take effect. An observation uses the tier on its own date.",
     "- **New Teachers:** employee IDs. Everyone else is Experienced.",
     "- **TIA Designations** and **DOI Teachers:** employee ID and name. Everyone in the district can see these.",
     "Until a list is uploaded, everyone is **Unknown** on it.",
     "### Visit Targets",
     "Set how often each tier and new teachers should be observed. **This Week** lists who's due. When two apply, the more frequent one wins."
    ]
   },
   {
    "id": "tracker-sheet",
    "title": "Uploading Feedback Cycles",
    "admin": true,
    "body": [
     "This is for districts whose feedback cycles are set to **Uploaded**.",
     "Choose **Upload Tracker Sheet…** on Data Imports and pick the sheet, as CSV or Excel.",
     "- Filling in a feedback or follow-up date later updates the same cycle.",
     "- Changing the campus, teacher, observer, date, or action step makes a new one.",
     "- Only the school years in the sheet are compared, so a new year's sheet leaves earlier years alone.",
     "Observers and teachers see their cycles once their names match for certain. Match the rest in **Data Quality**. Only admins see the sheet's notes."
    ]
   },
   {
    "id": "undo",
    "title": "Undoing Mistakes",
    "admin": true,
    "body": [
     "Most mistakes can be undone from **Data Imports**.",
     "- **Upload History:** choose **Undo…** to put things back as they were before an upload.",
     "- **Recently Deleted:** restore anything deleted in the last 30 days.",
     "- **Activity:** see who changed what. **Put Back…** undoes one change, and **Put Back All…** undoes a group.",
     "Anything someone changed again since is left alone unless you choose to replace it. Uploads and changes are kept for 400 days."
    ]
   },
   {
    "id": "backup",
    "title": "Backing Up and Deleting Data",
    "admin": true,
    "body": [
     "### Backup",
     "**Backup** on Data Imports saves everything in the district as one file. Restore it in the app.",
     "Keep the file somewhere safe. It holds private staff data.",
     "### Delete Data",
     "Delete Data removes one kind of data for everyone in the district, such as all observations or the roster. Uploading the files again brings it back."
    ]
   },
   {
    "id": "data-quality",
    "title": "Data Quality",
    "admin": true,
    "body": [
     "Data Quality lists what doesn't line up, with what to do about each. Open it from Data Imports.",
     "- **Campus Matching:** match a campus name in your files to the official one.",
     "- **Action Step Matching:** match a misspelled step to the right one in the guides.",
     "- **Campus Grade Bands:** choose a band for a campus whose grades aren't known.",
     "- **People waiting for an email:** add their emails so they can sign in.",
     "A match fixes what's already here and anything you upload later. Clear it to go back to the name as written."
    ]
   },
   {
    "id": "people",
    "title": "Adding People",
    "admin": true,
    "body": [
     "Only people you add can sign in, and each sees only what their roles allow. Open **Manage › People** to start.",
     "- **One person:** choose **Add Person**, then their role and what it covers.",
     "- **Many at once:** use **Upload User List…**. **Save Template…** gives you a sheet to fill in. Uploading adds and updates; it never removes anyone.",
     "- **Let them know:** nobody is sent an invitation. Open the person and choose **Copy Welcome Email**.",
     "- **An observer's first observation:** after they sign in, their page has **Copy First Observation Email**, with the steps to enter, submit, and release one. It goes away once they submit one.",
     "- **Codes not arriving?** **Copy Note for IT** asks your IT staff to let them through.",
     "### People from your uploads",
     "Observers and teachers in your files are listed as **Waiting for Email**, with no access. Add their emails to turn them on. If a file had the email, choose **Activate** instead."
    ]
   },
   {
    "id": "roles",
    "title": "Roles and Switches",
    "admin": true,
    "body": [
     "- **District Admin:** everything in the district, including imports and people.",
     "- **District User:** every campus, to look at.",
     "- **Campus User:** a campus or chosen teachers, to look at.",
     "- **Instructional Coach:** a campus's or chosen teachers' observations and feedback cycles.",
     "- **Observer:** enters observations and sees their own.",
     "- **Teacher:** their own released observations. Never their tier or private notes.",
     "- **Regional User:** for an education service center. Teachers' names are left out unless **Teacher Data** is on.",
     "A person can have several roles; the one that gives more access wins. **Switches** on a role turn pages on or off for one person. **Roles** on People explains each one."
    ]
   },
   {
    "id": "managing-people",
    "title": "Changing and Removing Access",
    "admin": true,
    "body": [
     "Open someone on **People** to see their **Effective Access**: everything their roles give them together.",
     "- **Change Covers…** changes which campuses a role covers.",
     "- **Caseloads:** set Covers to **Chosen Teachers** for a coach or campus user.",
     "- **Same Person As…** joins two records for one person, such as a name spelled two ways.",
     "- **View As** shows Observation Hub the way they see it. Nothing can be changed, and each use is recorded.",
     "- **Export Access…** saves everyone's access as a file you can edit and upload again.",
     "- **Review Access…** lists who can sign in, to remove people at the start of a year. Their observations stay."
    ]
   },
   {
    "id": "calendar",
    "title": "School Calendar",
    "admin": true,
    "body": [
     "Set the first day of school, holidays and breaks, and PM Routines in **District Settings › School Calendar**.",
     "- Each PM Routine runs from the day after the last one ends.",
     "- Holidays and breaks don't count as school days, in goals, visits, or feedback times.",
     "- Dates must be in the current school year (July 1–June 30).",
     "### A new year",
     "**Start a New School Year** sets the new first day and keeps last year's calendar under **Past School Years**. Observations, tiers, and leaders stay. Then review who should keep access."
    ]
   },
   {
    "id": "district-settings",
    "title": "District Settings",
    "admin": true,
    "body": [
     "District Settings changes the district for everyone in it.",
     "- **Name, Colors, and Logo:** the name comes from TEA's directory, and only super admins can change it.",
     "- **Campuses:** turn campuses on or off.",
     "- **Campus Leaders:** who's on the Leader Board, and the weekly goal.",
     "- **Feedback Cycles:** how many school days feedback and follow-ups have.",
     "- **Data Rules:** the Classroom Culture look-for, and corrections for misspelled names.",
     "- **Action Step Mapping:** the category and phase each step counts toward.",
     "Custom colors and the logo are set in the app."
    ]
   },
   {
    "id": "districts",
    "title": "More Than One District",
    "admin": true,
    "body": [
     "Switch districts with the menu at the top of the sidebar. Each has its own data, calendar, and settings.",
     "**All Districts** shows them together, to look at. Each district's own tiers, holidays, and hidden campuses still apply. Profiles, the Leader Board, and settings are in each district."
    ]
   },
   {
    "id": "hub-admin",
    "title": "Observation Hub Admin",
    "admin": true,
    "body": [
     "Only super admins have this section. It's the same whichever district is open.",
     "### Districts",
     "- **Add a district** from TEA's list. Its name, number, and campuses come with it.",
     "- **District Contact** is the person Help tells the district to ask. Leave it blank and people see the district's longest-standing admin.",
     "- **Setup** chooses whether the district enters observations here, and whether feedback cycles are made from observations, uploaded, or off. Changing it keeps what's already there.",
     "- **Delete District…** takes it away from everyone at once and erases it 30 days later. Until then, **Cancel Deletion…** brings it back.",
     "### Regional Users and Super Admins",
     "Regional users can cover one district, one region, or all of them. Super admins are listed to look at only."
    ]
   }
  ]
 },
 {
  "title": "Settings and Account",
  "articles": [
   {
    "id": "sign-in",
    "title": "Signing In",
    "admin": false,
    "body": [
     "Use your **work email**, the one your district gave Observation Hub. You'll get a 6-digit code from hello@observationhub.app. There's no password.",
     "### If it doesn't work",
     "- **No code?** Check your junk folder. Codes last 10 minutes, and you can send a new one. If none arrives, your district's IT staff may need to allow hello@observationhub.app.",
     "- **Email not recognized?** Check for typos and use your work email. If that doesn't help, ask your district's contact, or email hello@observationhub.app.",
     "### Apple and Google",
     "They work if they use your work email. If yours is a personal one, sign in with a code first, then add it under **Sign-In Methods** in Settings.",
     "On a shared computer, sign out when you're done. You're also signed out after 30 minutes without use."
    ]
   },
   {
    "id": "settings-layout",
    "title": "Your Settings",
    "admin": false,
    "body": [
     "Settings is about you and this device. What changes a district for everyone is in **District Settings**, for its admins.",
     "- **Weekly goal:** how many observations you aim for. Campus leaders' goals follow the Leader Board.",
     "- **Inbox:** which reminders you get.",
     "- **Hide Unscored:** leaves out observations with no scores. It's on to start.",
     "- **Hide Unreleased:** leaves out what teachers can't see yet.",
     "- **Shown Campuses:** hides campuses you don't need."
    ]
   },
   {
    "id": "privacy",
    "title": "What's Private",
    "admin": false,
    "body": [
     "- **Private notes** are seen only by the person who wrote them and the district's admins.",
     "- **Teachers** see only what's released to them, and never their own tier.",
     "- **Students:** leave their names out of anything you write. Describe them instead, like \"a student at the back table.\"",
     "- When your roles change, anything you can no longer see leaves this device."
    ]
   },
   {
    "id": "data-sync",
    "title": "Keeping Up to Date",
    "admin": false,
    "body": [
     "Beside the page's title, **Updated** says when this browser last checked, and **Data last changed** when your district's data last changed. A small bar fills while new data downloads."
    ]
   },
   {
    "id": "names",
    "title": "How Names Are Shown",
    "admin": false,
    "body": [
     "Tables show \"Last, First\" and cards show \"First Last\". Names in all capitals are fixed automatically.",
     "District admins can correct a misspelled or preferred name in **District Settings › Data Rules**. Only how it's shown changes.",
     "Teachers on a roster without names show by employee ID until a later file has them."
    ]
   },
   {
    "id": "sample",
    "title": "The Sample District",
    "admin": false,
    "body": [
     "The Sample District is made up, so you can try anything. A yellow banner says so on every page.",
     "- Enter observations, give follow-ups, and upload files. Nothing is sent to anyone.",
     "- **Manage › People › View As** shows it as a teacher, observer, coach, or admin would see it.",
     "- **Setup** in District Settings shows how it looks for a district that uploads everything.",
     "- **Reset Sample Data** starts over."
    ]
   },
   {
    "id": "account",
    "title": "Your Account",
    "admin": false,
    "body": [
     "Your roles are listed in **Settings**. Only your district's admins can change them.",
     "### Signing out",
     "Signing out removes your districts' data from this browser.",
     "### Delete Account",
     "This removes your roles, your sign-in, your Inbox, and your saved views. Observations and notes you wrote stay with your district, which owns them. To come back, email hello@observationhub.app."
    ]
   }
  ]
 }
];
