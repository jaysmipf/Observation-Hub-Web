// Help for people using the website (the app's Help, for viewers), and the welcome shown the
// first time someone signs in (the app's viewer welcome).

import { el } from "./ui.js";
import { storage } from "./storage.js";

const articles = [
  {
    title: "Getting Around",
    body: [
      "The sidebar lists the pages your roles allow. **At a Glance** shows one card per page with its headline number; click a card to open the page. Click a section's heading, such as **Observation Data**, to fold or open it; **Manage** starts folded, and the browser remembers yours. On a wide screen, the button beside Observation Hub shrinks the sidebar to its icons (point at one to see its name) and widens it again; the browser remembers your choice. On a phone, open the pages with **☰ Menu** beside the page title.",
      "What you see follows the roles your district gave you (Settings shows them): district admins and users see every campus; campus users and coaches their campuses or teachers; observers their own observations; teachers their own Teacher Profile.",
      "Beside the page title, a small bar fills while new data downloads. Then **Updated** says when this browser last checked, and **Data last changed** when the data you can see in the district last changed (observations, T-TESS evaluations, feedback cycles, the roster, or teacher lists).",
      "Cards with a table have **Export CSV** (the download icon), which saves every row (not just the first 10) as a file Excel opens. Cards with a table or chart have **Copy as Image** (the copy icon) to paste into an email or slides; browsers that can't copy pictures save a PNG file instead, and a very long table's picture shows its first 120 rows. PDFs and copied images print the charts' numbers (where a chart has several lines, each line's latest). **Export PDF** (the page icon beside a dashboard's title) opens the print window with the page alone, headed by your district and the date, every table opened in full; choose **Save as PDF** there to keep a PDF. This Week prints too, as a list to carry with you. Profile PDFs say **Confidential** at the foot of each page.",
      "**Saved Views** (the bookmark beside a dashboard's title) keeps the page with its filters, dates, Showing, and grouping under a name to open again. Rename or delete them there; saving under a name you already have replaces it. Only you see them. They're in your account, so they're on any computer you sign in on. The app's saved views are separate.",
      "**Settings › Profile Reports** prints every Campus, Observer, or Teacher Profile you can open as one PDF, one profile per page: choose the dates, Charts By (Week, Month, or PM Routine), and optionally one campus, then **Make PDF…** and **Save as PDF**. Only profiles with observations or T-TESS evaluations in the dates are included. (The app can also save them as separate PDFs in a .zip file.)",
      "If you have roles in more than one district, a **District** menu appears in the sidebar. Choose a district to see it on its own, with its own calendar and PM Routines, or **All Districts** to see them together, grouped by District. Profiles and the Leader Board are in each district.",
      "The filters at the top of each page are shared by every page, so a filter you set stays on as you move around. Campus, Observer, and Teacher are always shown; the rest (Grade, Subject, Teacher Tier, and more) are under **More Filters**, and a filter you set there joins the bar until you clear it. Feedback Cycles adds filters of its own to the same row and menu (Subject, Action Step Category, Status, Month, PM Routine). **Clear Filters** removes them.",
      "When the district uploads them, **TIA Designation** (Acknowledged, Recognized, Exemplary, Master, or Non-TIA) and **DOI** (District of Innovation) appear in the filters and as columns in the By Teacher Group tables. The **New vs. Experienced**, **TIA Designation**, and **DOI** charts on Trends and T-TESS Trends always show: everyone is Unknown until the district uploads that list, and then anyone not on it is Experienced, Non-TIA, or Not DOI. A teacher without an Employee ID is always Unknown.",
      "Click a period on a chart (a week, month, or PM Routine) to filter to those dates; click it again to clear. Click a row in a Metrics by… table to filter to that campus, observer, or teacher.",
    ],
  },
  {
    title: "Entering Observations",
    body: [
      "People with the **Observer** role enter observations in **Observations** (in the app too). **+ New Observation** opens TEA's form: choose the teacher, and the form, grade, and subject fill in from their latest observation (change any of them). The start time is now and the end time 15 minutes later; both can be changed.",
      "**Previous Action Steps** lists the teacher's latest observations with action steps, newest first: date, observer, the steps, and each one's feedback cycle (feedback given, follow-up, who it's assigned to). Open cycles of yours appear even when they're older.",
      "Score every look-for **N/A** or **1–4**: each one needs an answer before you submit, and any left blank are marked. The companion guide's description of each score is under the look-for, with your score highlighted; with the companion guide shown, its descriptions are the choices (click one, with N/A beside them); **Show the companion guide** at the top switches to plain N/A 1–4 buttons. **Classroom Culture** is on the forms when the district uses it.",
      "If there is one, choose **one next action step** (optional) from the form's action step guide (its \"how\" shows below), or **Write My Own** as what to do and how.",
      "**Praise** and **Area of Growth** go to the teacher. **Observation Notes** are private: only you and the district's admins read them. In all of them, leave out students' names and describe them instead.",
      "The date must be in the current school year (July 1–June 30), as must every date you type: feedback and follow-up dates, tiers, and the School Calendar. Drafts save as you go once a teacher is chosen, and count nowhere until you **Submit**; a short note at the bottom then says it was submitted. Only you and the district's admins see them. A submitted observation counts on the dashboards; you can still change it and **Save Changes**. Right after you submit, choose **Release to Teacher** or **Not Now**; later, open it and choose **Release to Teacher** at the top. The teacher then sees the scores, the action step, and the praise and area of growth, and it can't be changed.",
      "Teachers find their released observations in **Observations** (Your Classroom).",
      "Click an observation's row in the Data Table's **Each Observation** view, or in a Teacher Profile's Observations, to see it. District admins can release an imported observation still marked \"Not Viewable\" there (it stays released whatever later uploads say), and can **Delete Observation**, even a released one; an imported one comes back if a later upload still includes it.",
    ],
  },
  {
    title: "Observations and Evaluations",
    body: [
      "**Observations** (under Observe) lists every observation your roles let you see, newest first. Choose a view: **All**, **My Campus** (campus users and coaches), **Mine** (observations you did, with your drafts), **My Follow-Ups** (feedback cycles assigned to you that aren't complete), **Not Released**, **Delayed** (feedback or follow-up running late), or **Your Classroom** (teachers). Search by teacher, campus, observer, action step, or who it's assigned to, and use the filters. Each row shows the feedback cycle's status and who it's assigned to; click one to open it. Observers start new observations here with **+ New Observation**.",
      "**Evaluations** lists T-TESS evaluations the same way (for people with the T-TESS switch): **All**, **My Campus**, **Mine** (evaluations you did as the appraiser), **Not Released**, and **Your Classroom**. Click one to see its ratings by domain; district admins can **Release to Teacher** one its export marked Not Viewable (later uploads keep the release). Evaluations arrive from uploads for now.",
    ],
  },
  {
    title: "Feedback Cycles",
    body: [
      "Every observation with a next action step (entered or imported) starts a feedback cycle. It's assigned to the **Follow-Up By** person chosen on the observation form (an observer or instructional coach), or the observer; **None** starts no cycle. It's complete with a **Feedback Given** date and a **follow-up**: an observation, or just a date. An imported observation's **Document Status** date (\"Viewable on …\" when it was released, or \"Viewed on …\") fills a blank Feedback Given date. When feedback is given, record **how**: **In Person** or **By Email** (in the cycle's window, or when releasing an observation). **How Feedback Was Given** (by observer and by campus) shows each one's feedback in person, by email, and not recorded, and the **% In Person**; feedback dates from an export's Document Status are Not Recorded. **By Day and Time** shades each hour of each day of the week by how many cycles' observations began then; click a day to filter to it.",
      "Statuses count school days: **In Progress**, then **Feedback Delayed** when no feedback is given within 2 school days of the observation; **Assigned** once feedback is given, then **Follow-Up Delayed** when there's no follow-up within 2 school days of the feedback; **Complete**. An uploaded cycle with no observation date shows **Observation Date Blank**. District admins can change either number (1 to 10 school days) in **District Settings › Feedback Cycles**; a change applies to every cycle right away, including earlier ones. Weekends and the School Calendar's holidays and breaks don't count.",
      "**Uploaded feedback cycles:** a district can keep its feedback cycles in its own tracker sheet instead (a super admin chooses **Uploaded** on Districts). Feedback Cycles then shows the sheet's records to look at: click one to see all of it, and make changes in the sheet. There's no Assigned To, Action Required, Follow-Up By, or Inbox message for them, and the sheet's notes are seen only by the district's admins.",
      "**Action Required** at the top of Feedback Cycles lists your open cycles: assigned to you, or from your observations. Open one to change who it's assigned to, record when feedback was given, choose the follow-up observation (or just its date), and keep private notes (only the writer and the district's admins see them). When you release an observation, you're asked whether you've given the feedback; Yes records today. District admins also see how many open cycles are assigned to people who can't sign in yet.",
      "Any cycle opens from the **Feedback Cycles** table at the bottom of the page (search by teacher, campus, observer, or who it's assigned to; **Open Cycles Only** hides completed ones) and from **Waiting on Feedback or Follow-Up**. An observation's window shows its **Feedback Cycle**: who it's assigned to, its status, Feedback Given, the follow-up, and **Open Feedback Cycle…**. The person it's assigned to, the observer, and district admins can change it. In that table, a teacher's name opens their **Teacher Profile**.",
      "In Previous Action Steps, each earlier observation with an open cycle of yours has a **Follow-Up** box. Starting a new observation of that teacher turns it on for the newest one; submitting completes that cycle. Choose another observation's box instead if this one follows up on it, or turn it off.",
    ],
  },
  {
    title: "This Week and Visit Targets",
    body: [
      "**This Week** (under Observe) shows what to do next: teachers due a visit, your open follow-ups, your drafts, and your observations waiting to be released. Teachers and regional users don't have this page.",
      "**Visits Due** lists every teacher at the campuses your roles cover (the whole district for district admins and users and anyone covering every campus, or the teachers in your caseload) who is **Overdue** or **Due This Week**, most overdue first. Check **Show On Schedule** to see everyone, or pick one campus. Observers can click a teacher to start an observation of them.",
      "District admins set how often teachers should be observed under **Data Imports › Visit Targets**: every 1 to 12 weeks for each tier, for New Teachers, and for Teachers Without a Tier. When more than one applies (a new teacher in Tier 1), the most frequent wins. Any observation or T-TESS evaluation, by anyone, counts as a visit; drafts don't.",
      "A teacher is due that many weeks after their last visit, counted in school days (5 a week), so holidays and breaks push it back. A teacher not visited yet this school year is due that long after the First Day of School. Teachers never see their targets, and nobody sees their own row. Observers and coaches get the list from Observation Hub, which tells them only who's due and when, never a tier.",
    ],
  },
  {
    title: "Inbox",
    body: [
      "**Inbox** (under Observe) holds your messages, like email: who sent it, the subject, and when. Teachers get one when an observation of them is released. Observers and coaches get one when someone else assigns them a follow-up. When a feedback cycle has been **Feedback Delayed** or **Follow-Up Delayed** for more than a school day, its assignee and its observer each get one nudge for that delay (sent on weekday mornings). District admins get one when someone deletes 50 or more observations, evaluations, roster teachers, tiers, or teacher list entries within an hour, when an upload removes 50 or more, or when 200 or more are changed outside an upload; it says where to put things back (Recently Deleted, Upload History, or Activity).",
      "**Reminders** come to your Inbox too: **Weekly Goal** on Thursday afternoons when you're below your weekly observation goal, and **Unreleased Observations** on weekday mornings when any of your observations has waited more than 5 school days to be released (one message, kept up to date until you read it, and removed once nothing is waiting). Both are on until you turn them off in **Settings › Inbox**, which also lists the messages that always arrive. Your choices and your weekly goal are saved in Observation Hub, so they're the same here and in the app. Nothing is emailed or sent as a notification.",
      "Unread messages are bold with a dot, and the sidebar shows how many. Opening one marks it read; **Mark as Unread** (the envelope) and **Remove** (the trash can) are beside each message, with **Mark All as Read** at the top. Read and unread are the same in the app.",
      "A message opens its observation or feedback cycle. To give a follow-up to someone else, choose **Open Feedback Cycle** and change **Assigned To**: they get a message. In lists, Assigned To says **Me** for yours.",
      "In the public sample, choose who you are (one of the sample's observers) at the top of Observations or Inbox, then enter observations, assign follow-ups, and work on feedback cycles. Everything stays in your browser; **Reset Sample Data** starts over. **View the sample as a role:** **People** (under Manage) lists made-up people for every role (district admin, district user, campus users, a coach, a coach with a caseload, the sample's observers, and its teachers). **View As** opens the sample as that person: only the pages their role opens and only the data the database would give them (a teacher sees their own released observations and never a tier). A banner says who you're viewing as; **Stop Viewing** puts the whole sample back. Changes made meanwhile aren't kept.",
      "**Try another setup in the sample:** **District Settings › Name and Colors › Setup** (in the public sample only) turns **Entering Observations** off and on and chooses where **Feedback Cycles** come from, so you can see how Observation Hub looks for a district that uploads everything. **Uploaded** shows a made-up tracker sheet's cycles, and Data Imports takes a sheet of your own. Your choices stay in your browser, and **Reset Sample Data** turns everything back on.",
    ],
  },
  {
    title: "People and Roles (District Admins)",
    body: [
      "**People** (under Manage) lists everyone with a role in the district, for its district admins and super admins, grouped by role with the most access first; someone with several roles is listed under each. Search, or use **Show** for people waiting for an email, needing Activate, or who haven't signed in. **Roles** explains what each role is for and sees, its switches' defaults, and which pages each role opens.",
      "**View As:** open someone on **Manage › People** and choose **View As** to see Observation Hub the way they do: only the pages and data their roles open (all their roles in this district together, with their switches). It works for everyone in the district except yourself, other district admins, and super admins. For someone waiting for an email or activation, it shows what they'll see. It's view only: nothing can be entered, released, or changed, and opening a teacher's observation doesn't mark it viewed. Their Inbox, unfinished drafts, and private notes are never shown. **Stop Viewing** in the banner, opening another district (or All Districts), or reloading the page ends it; a short note says so when you change districts. Each use is recorded: **View As History…** on People lists who viewed as whom, and when.",
      "Every observer and teacher in uploaded observations, T-TESS, and the roster becomes a person here, already linked to their observations (observers by name, teachers by employee ID), marked **Waiting for Email**: they can't sign in and nothing is shared with them. A waiting observer gets an Observer role at each campus they observed at. An email from an export shows **Needs Activation** instead. **Needs Your Attention** offers **Add Emails…**, **Download People Missing Emails…** (a CSV with everything but the emails, to fill in and upload), and **Activate All…**.",
      "Click a person to see **Effective Access** (everything their roles give together and which role gives it; the role that gives more access wins, each switch within its own role's campus or teachers), **Observed At**, their email or a field to add one (which starts their roles), **Copy Welcome Email** until they've signed in (a message with their sign-in steps to paste into your own email program), each role's switches (saved at once), and waiting roles. **Change Covers…** sets an observer, campus user, or coach role to the whole district or chosen campuses (with the campuses they observed at as a shortcut). **Same Person As…** joins two records for one person; the one with an email is kept and later uploads with either spelling go to them. **Remove Person…** (waiting for an email) leaves their observations unlinked. **+ Add Person** gives someone a role: the whole district, a campus, or chosen teachers; **Regional Users** (from an education service center) are listed when they can see this district, whether through the district, its region, or all regions; only super admins add, change, or remove them.",
      "Roles: **District Admin** (everything in the district, imports, people), **District User** (every campus, read only), **Campus User** (a campus or chosen teachers), **Observer** (enters observations, sees their own), **Instructional Coach** (a campus's or chosen teachers' observations and feedback cycles), and **Teacher** (their own released observations and feedback, never their tier or private notes). Switches: **T-TESS**, **Feedback Cycles**, **Leader Board**, **Leader Board Numbers**, **All Observer Profiles**, **Teacher Growth**, and **Observer Calibration** (regional users: **Teacher Data** in place of the numbers and profiles); leave one on Role Default, or turn it on or off.",
      "**Leader Board** is on for everyone whose role covers campuses; turn it off to hide the page, its At a Glance card, and the rank on Campus Profile from that person. **Teacher Growth** and **Observer Calibration** are about individual people, so only admins see them until you turn them on for someone; the page then shows the campuses or teachers their roles cover. Admins always have all three. For regional users, these three also need Teacher Data.",
      "**Leader Board Numbers** shows every campus's counts and goals on the Leader Board (on by default for district and campus users; off for coaches, who then see other campuses' ranks only, with numbers for their own campuses). Campus users and coaches see every campus ranked, from each leader's counts (never teachers or scores). **All Observer Profiles** opens every observer's profile; observers without it see their own as **My Profile** (the observations linked to them). **Regional users** see the district's dashboards with teachers left out (no names, notes, or teacher pages) unless their **Teacher Data** switch is on.",
      "**Caseloads:** for a campus user or coach, set Covers to **Chosen Teachers**, then search and check off as many as you like. Their page shows one **Caseload** row; **Edit Caseload…** changes who's in it. Someone with only a caseload sees those teachers' data, and not Campus Profile, Coverage, or the Leader Board.",
      "**Export Access…** saves everyone's roles, campuses, caseloads, and switches in the user list's own columns, with when each person last used Observation Hub and who's still waiting for an email. Edit it and upload it again: uploading adds and updates, and never removes.",
      "**Review Access…** lists everyone with their roles and when they last used Observation Hub, all checked. Uncheck who should lose access, then **Remove Access**. Save the access file first when it's offered: uploading it is how to give access back. Only access is removed; observations and notes stay. You can't uncheck yourself, and regional users and super admins aren't in the list. **Start a New School Year** offers it too.",
      "**Upload User List…** reads a CSV or Excel file with one row per person per role: **Name** (Last, First), **Email**, **Role**, **Campus** (TEA numbers or names; separate several with semicolons; or a group: **All Elementary**, **All Intermediate**, **All Middle**, **All Junior High**, **All High**, or **All**), **Employee ID** for teachers, **Teacher IDs** to cover particular teachers, and **Yes**, **No**, or **Default** for each switch (a blank keeps what's set now). A group gives a role for each campus that's in that Grade Band today, so upload the list again after adding a campus; **All** is the whole district, including campuses added later. **Download Template…** gives the headings with examples. Before saving you see the new people, new roles, switch changes, rows that couldn't be read, and who isn't in the file; saving never removes anyone's roles.",
    ],
  },
  {
    title: "Periods and Dates",
    body: [
      "**Showing** (Week, Month, PM Routine, or All Dates) is at the top of At a Glance, the Leader Board, and the Observation Data and T-TESS Data pages, with the dates it covers beside it. The page's numbers, tables, and breakdowns cover the latest week, month, or PM Routine with observations, or every date in the filters. Your choice carries over from page to page, so a card on At a Glance shows the same number as the page it opens.",
      "**What doesn't change with Showing:** charts over time show every date in the filters, and work still to do (feedback cycles waiting, observations not released or not viewed) always counts everything in the filters, **as of today**. Cards that need history, like Did the Action Step Work?, say **Every date in the filters**.",
      "**With dates in the filters:** choosing dates switches Showing to All Dates, so you see all of them, and clearing them switches back. Choose Week, Month, or PM Routine again for the latest one inside those dates.",
      "Profiles cover every date in the filters, and **Charts By** sets their charts' points. Teacher Growth has **Compare By**. T-TESS pages follow Showing with the latest week, month, or PM Routine **with evaluations**, which can be earlier than the latest one with observations; their At a Glance cards then say which. **Coverage** and the **Leader Board** also have **Other Dates**.",
      "The **date menu** in the filters narrows every page to a range: This School Year, This Month, Last 30 Days, a whole school year, a PM Routine, or your own dates.",
      "Weeks run Monday to Sunday. School days skip weekends and the district's holidays.",
    ],
  },
  {
    title: "Observations",
    body: [
      "Look-fors are scored 1 to 4; N/A and blanks are left out of averages. **High Quality** is an observation whose average is 3 or higher. Numbers round half up everywhere (2.125 shows as 2.13), and a change is worked out before rounding, so it can differ by 0.01 from subtracting the two numbers shown.",
      "- **Trends:** a strip of numbers for the dates in Showing, each with its change from the period before (green up and red down for quality measures, gray for counts; percentages change in points) and a small line of recent periods, then counts, averages (with a dashed line at 3, the High Quality line), High Quality, and % With Action Step over time.",
      "- **Look-Fors:** each look-for and category over time, the mix of 1s to 4s, **Score Mix by Group** (campus, observer, grade, tier, and more), and **Teachers by Average** (each teacher counted once by their average, so teachers observed most often don't outweigh the rest). **By Time of Day** shows observations by the hour they began, with their average and High Quality share.",
      "- **Data Table:** every number by group for the dates in Showing. **Rows** lists one row per group, each observation, or each group's history (Every Week). Choose columns, a heatmap, formatting rules (**Add Score Color Scale** uses the score colors: blue 3 and up, orange 2s, red below 2), or Compare with Previous Period; Export CSV saves what's shown.",
      "- **Document Status:** whether observations reached teachers. An observation counts as viewed when the export says so, or once its teacher opens it in Observation Hub; T-TESS evaluations the same way. **Viewed Within 2 Days** is out of the ones teachers have viewed. **Action Steps** and **Feedback Cycles** follow coaching; a step the observer wrote counts too, and one that isn't in the Action Step Guides shows as Written by Observer.",
      "- **Did the Action Step Work?** (Action Steps) compares the teacher's average for each step's category where it was assigned with the follow-up (the feedback cycle's follow-up observation, else the next observation). **Typical** is how much that category usually changes from the same starting score with no step in it, and **Beyond Typical** is the step's change minus that, since low scores tend to rise on their own. Higher, Same, Lower, and Held split the follow-ups; Group By switches to Category, Observer, or Campus. **Same Step Again and Again** lists teachers given the same step 3 or more times without their category average rising. A Teacher Profile's **Action Steps and What Followed** shows each of that teacher's steps the same way. **By Day and Time** shades each hour of each day of the week by how many action steps were assigned then; click a day to filter to it.",
    ],
  },
  {
    title: "T-TESS",
    body: [
      "T-TESS ratings run 1 (Improvement Needed) to 5 (Distinguished). **% Proficient or Above** is the share of evaluations averaging 3 or higher.",
      "T-TESS Trends, Dimensions, Data Table, and Document Status work like their observation pages, with the same **Showing**: the latest week, month, or PM Routine with evaluations, or All Dates. Evaluations not released or not viewed always count everything in the filters, as of today.",
    ],
  },
  {
    title: "Profiles and Comparisons",
    body: [
      "Campus, Observer (or My Profile), and Teacher Profiles show one campus or person. Only the dates in the filters apply to them. **Teacher Profile** lists the teachers your roles cover, and anyone in the observations and evaluations you can see.",
      "A teacher looking at their own profile doesn't see Not Released counts, since they only see observations released to them. A Teacher Profile lists every observation in one **Observations** table, with its action steps, its feedback cycle's status, and its Document Status, and **Observation Document Status** counts how many were viewed, released but not viewed, or not released. **Score Mix by Look-For** shows the 1s through 4s for each look-for. **Observations and T-TESS** sets the two side by side: the broad areas (Learning Environment with Domain 3, Instruction with Domain 2), then closer pairs (Routines with 3.1, Classroom Management with 3.2, Classroom Culture with 3.3, Monitoring & Responding with 2.5). Each side shows its distance from its bar (3 for High Quality; 3 for Proficient) and how many observations or evaluations it rests on; only observations from the evaluations' school years count. **Close** means one side is within 0.25 of its bar, too near to call a disagreement. **Day and Time Observed** (and an Observer Profile's **Observations by Day and Time** and **Evaluations by Day and Time**) shades each hour of each day of the week by how many began then, with totals for each day and hour; **No Time** counts those without a begin time, and without any begin times it shows each day's count.",
      "A profile compares with everyone else only when there are at least 3 others with 10 observations between them, so small groups aren't singled out. The ▼ on a bar marks the comparison.",
    ],
  },
  {
    title: "Coverage and the Leader Board",
    body: [
      "**Coverage** shows which teachers haven't been observed (or evaluated) in the dates you choose, and how often each is visited. Its dates are the ones in **Showing** or in **Other Dates** beside it: **Last 30 Days** or **This School Year**, which only Coverage has. It opens on Last 30 Days and remembers your choice. While the filters have dates, it covers those instead. T-TESS opens on This School Year. With a Teacher Roster it counts everyone on it you can see (a campus user's own campuses). **Observations by Day and Time** shades each hour of each day of the week by how many began then, with totals for each day and hour. Days with none are left out.",
      "The **Leader Board** shows each campus's rank from the district. Your own campuses show their leaders' progress toward the weekly goal. A leader linked to a person counts every observation they own, however an export spells their name. Its **At a Glance** card counts the leaders at their goal: the whole district's for admins and district users, or your own campuses' (with their ranks) for campus users and coaches. People who see ranks only get the number of campuses ranked and the top one. The card and the page cover the same dates: the ones in Showing, within any dates in the filters, or in Other Dates. Beside Showing, **Other Dates** has **Last Week** and **Last Month**: the whole week (Monday–Sunday) or month before this one, for looking back once it's finished, with the goal scaled to its school days. It remembers your choice, its At a Glance card uses the same dates, and choosing Week, Month, PM Routine, or All Dates goes back to Showing. Other Dates aren't offered while the filters have dates.",
    ],
  },
  {
    title: "Teacher Growth and Observer Calibration",
    body: [
      "These pages are for people who see the whole district.",
      "**Teacher Growth** averages each teacher's observations in each week, month, or PM Routine and compares their latest period with the one before (**Compare By**). **Trending Down** counts teachers lower in each of their last two periods. Choose how many scored observations a period needs (1+, 2+, 3+). Click a teacher to open their Teacher Profile. **Returning Teachers: This Year vs. Last** lists every teacher observed in both years with their average in each. **This School Year vs. Last** lines the years up by **school days** from each year's First Day of School when both are known (this year's from School Calendar, last year's kept by Start a New School Year), else by calendar date from July 1; its average leaves out a look-for scored in only one of the years.",
      "**Observer Calibration** compares each observer's average with everyone's. **Farthest from Everyone** shows the 10 highest and 10 lowest (**Show More Observers** between them opens everyone else); the table shows each observer's share of 1s through 4s. Switch to **T-TESS** for ratings 1–5. Observers with only a few observations are left out (choose the minimum). Use it to plan calibration, not to judge observers.",
    ],
  },
  {
    title: "Data Imports (District Admins)",
    body: [
      "District admins and super admins upload the district's teacher files on **Data Imports** in the Manage section: the **Teacher Roster**, **Teacher Tiers**, **New Teachers**, **TIA Designations**, and **DOI Teachers**. Each upload replaces that whole list for everyone in the district; the app picks it up at its next sync. A roster without names shows teachers by Employee ID until a later roster or export has their names; People and observations entered here then take them too.",
      "Choose **Upload File…** and pick a CSV or Excel file. The columns are guessed from their headings; change any of them in the menus above the preview. The preview shows what will be saved and lists any rows skipped (no Employee ID, a repeated teacher, a designation it couldn't read), then **Replace** saves it.",
      "Teacher Tiers take one column per date the tiers take effect, or a Tier column with one date you choose. \"2\" reads as Tier 2. Roster campuses are matched to the district's campuses, even when spelled differently. In the public sample you can try it with your own made-up file; it stays in your browser.",
      "The columns you choose are remembered for the district, so the next file with the same headings is read the same way, even with the columns in another order.",
      "**Visit Targets** set how often each tier, new teachers, and teachers without a tier should be observed; **This Week** lists who's due.",
      "**Teacher Tiers** lists each teacher's tier today and their history. Click a teacher to set a tier from a date (observations from then on use it), delete one entry, or remove their tiers; **Add Teacher Tier…** gives a tier to a teacher who has none.",
      "**Observation and T-TESS Exports:** upload the observation system's exports (one file per form, or several at once). Each is a full copy of its form: new observations are added, changed ones updated, and observations of that form missing from it are removed. Before saving, the website shows how many would be removed; if it's a lot (the export may have been filtered), it waits for you to confirm. Releases and teachers' views recorded in Observation Hub stay. Action steps take the guides' exact names and campuses the district's names, as in the app.",
      "**T-TESS Observation exports** and **Google Form walkthrough exports** upload the same way, in the same card. A T-TESS export missing more than half of the district's evaluations looks filtered and is refused. A district's observations come from one kind of file: observation system exports or walkthrough forms.",
      "**Feedback Cycles** (a district whose feedback cycles are **Uploaded**): choose **Upload Tracker Sheet…** and pick the sheet as a CSV or Excel file. Match its columns the first time; later uploads use the same ones. Each upload adds new cycles, updates ones that changed (a feedback or follow-up date filled in later updates the same cycle), and removes ones no longer in the sheet, waiting for you to confirm when there are many. Only the school years in the sheet are compared, so a new year's sheet leaves earlier years alone. Changing a row's campus, teacher, observer, observation date, or action step makes it a new cycle in place of the old one.",
      "Who sees an uploaded cycle depends on its campus, teacher, and observer. Campus roles see the ones at their campuses, observers the ones with their name, and teachers their own, when the sheet's first and last name match one teacher at that campus. For a name that isn't certain (a last name alone, a nickname, a misspelling), match it on **Data Quality**, and those people see its cycles.",
      "**Upload History** lists every upload of observation and T-TESS exports and feedback cycle sheets, from the website and the app: when, who, which files, and what it did. **Undo…** shows what undoing an upload would do, then puts things back as they were before it: what it added is deleted, what it changed goes back, and what it removed comes back. Anything someone changed since is left as it is. Uploads are kept for 400 days.",
      "**Recently Deleted** lists observations and T-TESS evaluations deleted in the last 30 days, grouped by who deleted them and when (everything one person deleted within a few minutes, such as Delete Data, is one group). **Restore…** brings a group back for everyone, with its feedback cycles and private notes.",
      "**Activity** lists who changed what, newest first: observations, T-TESS evaluations, feedback cycles, the roster, tiers, teacher lists, and settings, from the app, the website, and uploads, grouped by person, kind, and time. **Show Changes** lists each change in words (a tier change reads \"Tier 2 → Tier 3\"). Private notes show only that one changed, never what it says. **Put Back…** beside a change returns it to how it was before (a setting's keys, a tier, a roster or list row, an observation or evaluation); if the same thing changed again afterward, it asks before replacing that too. **Put Back All…** beside a group puts back every change in it; anything changed again afterward is left as it is unless you choose to replace it too.",
      "**Removed Observations** lists observations and T-TESS evaluations an upload left out. **Restore** counts one again; **Delete Permanently** deletes it (a later upload that includes it brings it back).",
      "**Other layouts (Match Columns):** an observation file the website doesn't recognize (another district's Google Form or system) opens **Match Columns**: choose which column holds the date, teacher, observer, campus, each look-for, action steps, and notes (the website guesses from the headings), check the preview, then **Save and Upload**. The match is saved with the district, so later uploads of that kind of file are read by themselves, on the website and in the app. Each upload is a full copy of that file's observations. Saved matches are listed under Observation and T-TESS Exports with **Edit…** and **Remove**. T-TESS evaluations in other layouts are uploaded in the app for now.",
      "**Backup** downloads everything in the district as one file: observations (with the notes you can read), T-TESS evaluations, feedback cycles, the roster, tiers, lists, settings, and Match Columns choices. Keep it somewhere safe; it holds private staff data. In the app, Data Imports › More › **Restore from Backup…** reads it, replacing that district's data.",
      "**Delete Data** deletes one kind of data for everyone in the district: all observations (with their feedback cycles and notes), all T-TESS evaluations, uploaded feedback cycles, teacher tiers, the New Teacher, TIA, or DOI list, the roster, or the school calendar. Devices delete theirs at their next sync. Upload the files again to bring it back.",
    ],
  },
  {
    title: "Observation Hub Admin (Super Admins)",
    body: [
      "The **Observation Hub Admin** section is the same whichever district is open. Super admins set up districts on **Districts**. Find a Texas district by name, county, or district number and choose **Set Up**: it's added with its TEA campuses (regular, open campuses on, as in the app). A district that isn't on TEA's list, such as one outside Texas, is added by name and starts with no campuses.",
      "**Delete District…** (beside a district on **Districts**, after typing its name) takes it away from everyone but super admins at once, and **30 days later** erases everything in it from Observation Hub, including the names, emails, and sign-in accounts of people with no role or work in another district. Until then it's listed under **Scheduled Deletions** with **Cancel Deletion…**, which puts the district and everyone's roles back.",
      "Then choose the district in the district menu and give people roles on **People**.",
      "**Rename…** (beside a district on **Districts**) changes its name for everyone in it. The name comes from TEA's directory, and **Use TEA Name** puts it back.",
      "**Setup** (when adding a district, then **Setup…** beside it) is how the district uses Observation Hub. **Entering Observations** off: every observation comes from an upload, so New Observation and drafts are hidden. Observations already entered stay, still count, and can be released; drafts are put away and come back if it's turned on again. **Feedback Cycles** are **Made from Observations**, **Uploaded** (admins upload the district's tracker sheet on Data Imports, and its cycles are only looked at), or **Off**. Uploaded hides Follow-Up By, Action Required, and cycles' Inbox messages. Changing to another choice keeps the cycles of the last one, hidden, in case you change back. Off hides Feedback Cycles, Follow-Up By, and their Inbox messages, and keeps the cycles already there. Turning them on again brings those back and makes any missed meanwhile, without Inbox messages about the past. District admins see the choices on **District Settings**.",
      "**Regional Users** lists everyone from an education service center in one place, with what they cover and whether **Teacher Data** is on. Each can cover **One District**, **All Regions** (every district), or one region from 1 to 20, and someone can have several. Regions and All Regions include districts added later. Add, change, and remove them here; **Regional User** is also a role in Add Person on a district's People page.",
      "**Super Admins** lists who has full access. It can't be changed in the app or on the website.",
    ],
  },
  {
    title: "Data Quality (District Admins)",
    body: [
      "**Data Quality** in the Manage section checks the district's data, like the app's: observations missing a date, Employee ID, or campus; action steps not in the guides; observations with no scores; T-TESS evaluations with no ratings; campuses in the Other grade band; roster campuses not in the data; campus leaders not found as observers; Name Corrections matching no one; people from uploads waiting for an email; and campus names not matched to the district's campuses. Where feedback cycles are **Uploaded**, it also lists the sheet's rows missing information, and the teachers and observers whose names aren't certain.",
      "Checks with something to look at are open, each with what to do. Some have fixing tools: **Action Steps Not in the Guides** (match a misspelled step to the guide step it means; the closest one is suggested), **Campus Names Not Matched** (match a name to the campus it means, or leave it as written), and **Campuses in the Other Grade Band** (choose a grade band), and the sheet's **teachers** and **observers** (match a name to the person it means, and they see those feedback cycles; **Names Already Matched** clears a match). A fix updates every record it touches right away, on the website and in the app.",
      "In the public sample you can try it after uploading a made-up file with a misspelling; fixes stay in your browser.",
    ],
  },
  {
    title: "District Settings (District Admins)",
    body: [
      "District admins and super admins change the district's settings on **District Settings** in the Manage section, the same settings as in the app. Everyone in the district uses them; the app picks up a change at its next sync.",
      "**Name and Colors:** the district's name and number (from TEA's directory; only super admins can change the name), its setup (to look at), and its colors for everyone in it (each keeps white text readable on buttons; custom colors and the logo are set in the app). Once the district has colors, the website uses them instead of each browser's choice.",
      "**Campuses:** the district's campuses from TEA's directory. Regular campuses start on; alternative, DAEP, JJAEP, and campuses under construction start off. Included campuses are offered in Campus Leaders and People.",
      "**Campus Leaders:** the weekly goal per leader and each campus's leaders for the Leader Board. Add a leader by choosing a campus and an observer (or typing a name, Last, First, for someone who hasn't observed yet), full or half time. A leader marked (by name) isn't linked to a person yet and counts observations by name.",
      "**School Calendar:** the first day of school, Holidays & Breaks (school-day counts skip them), and Performance Management Routines by the day each ends. **Start a New School Year…** sets the new first day and moves last year's first day, routines, and holidays to **Past School Years**, so last year's PM Routines stay in the date choices and charts (named with the year, \"PM Routine 1 (2025–26)\") and its holidays still count in school days.",
      "**Feedback Cycles:** how many school days (1 to 10, 2 to start) feedback has after the observation, and the follow-up after the feedback, before a cycle shows as Feedback Delayed or Follow-Up Delayed.",
      "**Data Rules:** turn the Classroom Culture look-for on for every observation form, and add Name Corrections for misspelled or preferred names (only how a name is shown changes).",
      "**Action Step Mapping:** the category and phase each action step counts toward, from the Action Step Guides; change one, or Reset to Action Step Guides.",
      "In the public sample you can try every section; changes stay in your browser until Reset Sample Data.",
      "Each change saves only the setting you changed, so changes made in the app at the same time aren't lost.",
    ],
  },
  {
    title: "Settings",
    body: [
      "**Display:** Hide Unscored, Hide Unreleased, the campuses shown, and the district colors. When something is hidden, **Some Data Hidden** appears beside the filters.",
      "**Your Name and Goal:** signed in, your observations are the ones linked to you (however an export spells your name), so your weekly goal on At a Glance needs no setting; the goal you set is saved in Observation Hub (the same in the app). In the public sample, choose yourself from the observers.",
      "**Inbox:** turn the Weekly Goal and Unreleased Observations reminders on or off, and see which messages always arrive.",
      "Settings is about you and this browser. Your name, goal, and reminders are kept separately for each district, whose name is shown beside them. What changes a district for everyone is on **District Settings**.",
    ],
  },
  {
    title: "What's Shared and Privacy",
    body: [
      "You see only what the roles your district gave you allow. Private notes are seen only by the person who wrote them and the district's administrators, and a teacher never sees their own tier.",
      "On a shared computer, sign out when you're done.",
      "**Signed out after 30 minutes without use:** if the page isn't clicked, typed in, scrolled, or touched for 30 minutes, in any of its tabs, you're signed out and this browser's copy is removed. \"Still There?\" appears a minute before; choose Stay Signed In to keep going. A sign-in left open when the browser was closed is signed out the same way.",
      "**The sample:** a yellow banner on every page says the data is made up, and printed pages say Sample Data at the bottom. Exit Sample (in the banner) closes the sample and asks for its access code again; the sample also closes after 30 minutes without use, with the same warning a minute before.",
    ],
  },
  {
    title: "Signing In",
    body: [
      "Sign in with your **work email**, the one your district gave Observation Hub. Observation Hub emails you a 6-digit code from hello@teks.page; enter it to sign in. There's no password.",
      "Codes expire after 10 minutes, and a new one can be sent every 30 seconds. If a code hasn't arrived, check your junk or quarantine folder, or ask district IT to allow mail from hello@teks.page.",
      "If the page doesn't recognize your email, check it for typos and make sure it's your work email. Still can't get in? Email hello@teks.page.",
      "You can also use **Continue with Google** or **Sign in with Apple** when that account uses your work email. If yours uses a personal email, sign in once with your work email code, then add Google or Apple under **Settings › Sign-In Methods**.",
      "When your roles change, the next update downloads again only what you can still see, and anything else leaves this browser.",
      "**Settings › Delete Account…** removes your roles in every district, your sign-in, your Inbox, and your saved views. Observations, evaluations, notes, and feedback cycles you did stay with your district, which owns them, and so does your name on its list. To use Observation Hub again, email hello@teks.page.",
      "Having a problem? Write to hello@teks.page with what happened. Leave out names and observations.",
    ],
  },
];

/// "**bold**" in help text, without using HTML.
function richText(text) {
  return text.split(/(\*\*[^*]+\*\*)/).filter(Boolean).map((part) => (part.startsWith("**") ? el("strong", {}, part.slice(2, -2)) : part));
}

function paragraph(text) {
  return text.startsWith("- ") ? el("li", {}, richText(text.slice(2))) : el("p", {}, richText(text));
}

export function helpPage({ view, setView }) {
  const query = (view.helpSearch ?? "").trim().toLowerCase();
  const search = el("input", { type: "search", placeholder: "Search Help", "aria-label": "Search Help", value: view.helpSearch ?? "",
    onChange: (e) => setView({ helpSearch: e.target.value }) });
  const shown = articles.filter((a) => !query || a.title.toLowerCase().includes(query) || a.body.some((p) => p.toLowerCase().includes(query)));
  return el("div", { className: "help" },
    el("div", { className: "row", style: "margin-top:0;margin-bottom:12px" }, search),
    shown.length ? shown.map((article) => {
      const parts = [];
      let list = null;
      for (const text of article.body) {
        const node = paragraph(text);
        if (node.tagName === "LI") { list ??= el("ul"); list.append(node); if (!parts.includes(list)) parts.push(list); }
        else { list = null; parts.push(node); }
      }
      return el("section", { className: "card help-article" }, el("h3", {}, article.title), parts);
    }) : el("p", { className: "muted" }, "No help matches that search."));
}

const welcomeKey = "observationHubWelcomeShown";

/// The first time someone signs in: what they can do and what stays private.
export function showWelcomeIfNeeded(sharedBy) {
  if (storage.getItem(welcomeKey)) return;
  const close = () => { storage.setItem(welcomeKey, "1"); dialog.close(); dialog.remove(); };
  const row = (title, text) => el("div", { className: "welcome-row" }, el("strong", {}, title), el("p", { className: "muted" }, text));
  const dialog = el("dialog", { className: "welcome", "aria-labelledby": "welcome-title" },
    el("h2", { id: "welcome-title" }, "Welcome"),
    el("p", {}, "Your district added you to Observation Hub."),
    row("Your Roles Decide What You See", "Each role in each district opens its pages: observers enter observations, district admins manage people, and so on. Settings lists your roles."),
    row("Always Current", "Observations, feedback cycles, and messages appear as they're entered or imported."),
    row("Private Details Stay Private", "Private notes stay with their writer and the district's admins, and teachers see only what's released to them."),
    row("Help Is in the Sidebar", "Help explains each page."),
    el("button", { type: "button", onClick: close }, "Get Started"));
  dialog.addEventListener("cancel", close);
  document.body.append(dialog);
  dialog.showModal();
}
