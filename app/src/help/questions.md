## Starting out

### What do I enter, and in what order? {#order}
Work from the simple lists to the rules:

1. Days and hours: how many days, and how many lesson times in a day.
2. Subjects, teachers and students.
3. Activities: who teaches what to whom, and how often.
4. Generate. With no rules yet, this should take seconds.
5. Add the rules you can't do without, such as when part-time teachers are in, and generate again.
6. Add rooms, then the rules that make a timetable pleasant, a few at a time.

Generating after each step is the most useful habit there is. If a timetable stops being possible, you know it was something you just added.

In FET: everything is in the Data menu, in about this order. Generate with Timetable > Generate new.
In Timetabler: a new timetable's Overview shows these steps and ticks them off.
Forum: 3259

### What is an activity? {#activity}
An activity is one lesson, or a set of lessons that belong together: a subject, who teaches it, who takes it and how long it lasts. "Maths with teacher T1 for class 7A, four times a week" is one activity split into four lessons.

You say who teaches what. FET then finds the day, the hour and the room.

In FET: Data > Activities > Add. Use the Split box when there is more than one lesson a week.
In Timetabler: Activities > Add, then set "Lessons a week".

### Our lessons aren't all the same length {#lengths}
An hour in FET is only a slot, so it can stand for any length of time. Pick a length that every lesson is a multiple of. If lessons last 45 and 90 minutes, let a slot be 45 minutes: the short lessons last 1 slot and the long ones last 2. If they last 30, 45 and 90 minutes, let a slot be 15 minutes: they last 2, 3 and 6.

Small slots give FET many more places to try, so generating is harder. Use the largest slot that works, and give each lesson its preferred starting times if lessons should only start at the bell.

In FET: Data > Days and hours > Hours (periods) per day, and the duration of each activity.
In Timetabler: Days and hours > Change days and hours, and "Length" when you add an activity.
Forum: 1367, 4931

### Why did FET do something no school would want? {#not-asked}
FET keeps to the rules it is given and knows no others. If nothing says that a class shouldn't have free hours in the middle of the day, or that a teacher shouldn't come in for a single lesson, a timetable with those in it is a correct one.

So when a result looks silly, ask which rule would forbid it, and add that rule. The usual ones are:

- no gaps for students
- a limit on gaps for teachers
- a smallest and largest number of hours a day
- each class starting at the first hour
- a limit on the hours a teacher spends with one class in a day

In FET: Data > Time constraints.
In Timetabler: Find a rule. Say in your own words what should never happen, and it opens the rule for it.
Forum: 6945, 6704

## Students

### Years, groups and subgroups: which do I use? {#students-sets}
A year is made of groups, and a group is made of subgroups. Use only as many levels as you need:

- **A class that always stays together** can be a year with nothing inside it.
- **A class that is sometimes split,** for example into two halves for science, is a year with two groups.
- **A year whose students mix,** with a different set of people for languages than for maths, needs subgroups.

A subgroup is a set of students who have exactly the same lessons. It can be a single student. Subgroups never share students, but groups can: the French group and the boys' sports group may both hold the subgroup "boys who take French". FET then knows that those two groups can't have lessons at the same time.

You rarely add an activity to a subgroup. Add it to the year or the group that takes it.

In FET: Data > Students. To get the subgroups made for you, use Years > Divide year by selecting categories.
In Timetabler: Students. "Divide into groups" does the same as FET's. Or list the real pupils and their classes on the Pupils page, and the subgroups are worked out for you.
Forum: 6829, 1546

### Students choose between subjects, such as French or German {#options}
There are two ways. Take the first if you can.

**All the choices at the same time.** Add one activity with the whole class and all the teachers: "Languages, class 7A, teachers T1 and T2". No groups are needed. The students and both teachers are busy at that time, and who goes to which teacher is up to you. It takes up one room, so if each choice needs its own, use [a virtual room](#two-rooms).

**The choices at different times.** Divide the year into groups, one for each choice, and add an activity for each group. Keep the number of categories small. Every new one can double the number of subgroups, and a year divided in five or six ways is often impossible to timetable.

If each student has a personal mix of choices, make one subgroup for each mix that a student really has, and leave out the mixes nobody takes.

In FET: Data > Students > Years > Divide year by selecting categories.
In Timetabler: Students > "Divide into groups". The Pupils page makes subgroups only for mixes that somebody takes.
Forum: 6674, 6332, 2576

### A subgroup has too many hours, or far too few {#subgroup-hours}
Check the hours of every subgroup before you generate. A subgroup has the lessons of its year, its groups and itself, added up, and each should come to about the same as a real student's week.

- **Too many:** "Cannot optimize for subgroup" usually means that the lessons don't fit in the time the students have. Look for a choice added for the whole year as well as for its groups.
- **Too few:** the subgroup is probably one that no student is in, or its lessons were given to another group. It does harm, because rules such as "no gaps" and "start at the first hour" still apply to it. With two lessons a week, both would have to be the first of the day.

In FET: Statistics > Students statistics, and choose the subgroups.
In Timetabler: Statistics > Students.
Forum: 2305, 1832

## Lessons

### How do I spread a subject's lessons over the week? {#min-days}
Split the activity into its lessons, and FET adds a rule that keeps them on different days: "min days between activities". A minimum of 1 day means different days. A minimum of 2 means at least one free day in between.

The rule starts at a weight of 95%, which lets FET put two lessons on the same day now and then. If that happens too often, raise it to 99% or more, or to 100% if it must never happen.

As long as lessons are joined by this rule, FET never puts more than two of them on the same day, whatever the weight. Without the rule it may put three on one day. So if you added the lessons one by one, add the rule yourself.

In FET: the weight is in Data > Time constraints > Activities, under min days between activities. To set it for every lesson at once, use Advanced > Spread the activities evenly over the week.
In Timetabler: "Spreading the lessons over the week" when you add the activity. For every lesson at once, use "Spread split lessons" on the Time constraints page.
Forum: 3818, 6957

### How do I ask for double lessons? {#doubles}
Make one lesson that lasts 2 hours. Five hours of science with two doubles is an activity split into 2, 2 and 1.

Don't add two single lessons and then a rule that keeps them together. It means the same to you, but to FET it is much harder. It also works against the rule that keeps lessons on different days.

A double lesson never runs past the end of the day, or over a time marked as a break.

In FET: Data > Activities > Add, and set each part's duration in the Split box.
In Timetabler: set "Length of each lesson, in hours" when you add the activity.
Forum: 5815, 5980

### Seven lessons a week, but only five days {#more-than-days}
Don't split it into seven single lessons that should be on different days. That can't be done: at 100% FET refuses to start, and below 100% it becomes much slower. Either:

- make some of them doubles: 2, 2, 1, 1 and 1
- add two activities, one with five lessons and one with two

In FET: this is one of the "Important tips" in the Help menu.
In Timetabler: you get a warning when you ask for more lessons than days.

### Two teachers or two classes in one lesson {#together}
Put them all in the same activity. An activity can have any number of teachers and any number of classes, and all of them are busy while it takes place.

If two lessons should happen at the same time but are otherwise separate, add two activities and a rule that they have the same starting time. Then each can have its own room.

In FET: choose more than one teacher or students set in Data > Activities > Add. The rule is in Data > Time constraints > Activities.
In Timetabler: choose them when you add the activity.
Forum: 7016

### Can FET decide which teacher takes a class? {#choose-teacher}
No. Every activity needs its teachers before FET starts, and FET won't swap them. If either of two art teachers could take a class, decide first, and share the classes so that both have a fair number of hours.

If the timetable then turns out impossible or poor, swap a class or two and generate again.

In FET: Advanced > Activity planning shows who teaches what, with each teacher's hours.
In Timetabler: list everyone who could take a class, and the app picks one of them each time you generate, sharing the hours fairly. Choose teachers shows who has what. The app decides before FET starts, so FET itself still never swaps a teacher.
Forum: 5926, 6026

### Lessons that happen every second week {#two-weeks}
FET plans one week that repeats. It has no odd and even weeks, but two tricks cover most cases:

- **Pair the lessons.** If class 7A has art in odd weeks and music in even weeks, add one weekly activity with both teachers. Both are then kept free every week.
- **Plan both weeks.** Enter ten days instead of five. Every weekly lesson then has to be entered twice, and nothing makes it fall at the same time in both weeks unless you add rules for that. Try it only if many lessons alternate.

In FET: the "Frequently asked questions" in the Help menu describe a third trick, with hours cut in half.
Forum: 5370, 5593

## Rooms

### Why do my lessons have no room? {#no-room}
FET only gives a lesson a room if a rule says which rooms it may use. Adding rooms to the list isn't enough.

The quickest rules to add are:

- a home room for each class
- a list of preferred rooms for each subject, such as the labs for science
- preferred rooms for an activity tag, if lessons of one subject need different rooms

If your classes simply stay in their own rooms, you can leave those rooms out and add only the ones that are shared, such as the gym.

In FET: Data > Space constraints. Statistics > Activities rooms statistics lists the lessons that will have no room.
In Timetabler: Space constraints > Add.
Forum: 3943

### Why does FET ignore a home room? {#home-room}
For one of these reasons:

- **A preferred room comes first.** If any rule gives the lesson a preferred room, the home room isn't used. The exception is a preferred room with a weight under 100%: when FET gives up on that room, it tries the home room.
- **The lesson has more than one class or teacher.** A class's home room is used only for lessons with exactly that class and no other. A teacher's home room is used only for lessons with that teacher alone. Give other lessons a preferred room.
- **The class and the teacher have different home rooms.** A lesson needs a room that is in both lists, and if there is none, FET refuses to start. Give home rooms to the classes or to the teachers, not to both, or give such lessons a preferred room.

In FET: Data > Space constraints > Students, or Teachers.
In Timetabler: Space constraints.
Forum: 6413, 7035

### Two classes in the gym at once {#rooms-shared}
A room holds one lesson at a time in FET, whatever its size. For a gym that takes two classes, add two rooms, "Gym 1" and "Gym 2", and give the sports lessons both as preferred rooms. FET then never plans more than two at once.

If the two classes are always taught together, add one activity with both classes instead. It needs only one room.

In FET: Data > Rooms, then Data > Space constraints > Subjects and activity tags.
In Timetabler: Rooms and buildings, then Space constraints > Add.
Forum: 2925

### One lesson that needs two rooms {#two-rooms}
Use a virtual room. It stands for several real rooms at once, and is made of sets: FET takes one room from each set, all of them different. For a lesson that needs the lab and any one classroom, the first set is the lab and the second set is all the classrooms.

Then give the lesson the virtual room as its preferred room. If you have set how many students rooms hold, set that for the virtual room as well, large enough for the lesson.

Virtual rooms make generating slower, so use them only where you need them.

In FET: Data > Rooms > Make/edit virtual.
In Timetabler: Rooms and buildings, then "Make virtual" in the room's menu.
Forum: 6933, 7037

## Rules and weights

### What does the weight of a rule mean? {#weights}
At 100%, a rule is never broken. If it can't be kept, there is no timetable.

Below 100%, it may be broken. Each time FET tries a place that would break the rule, it lets it through by chance: at 95% about one time in 20, at 99% one time in 100, at 99.9% one time in 1,000. FET tries places thousands of times, so the weight isn't the share of cases in which the rule is kept. A 50% rule does very little. A 99.9% rule is kept nearly always, unless it is impossible.

So:

- Start wishes at 95%, and raise the ones that are broken too often.
- Keep 100% for what must hold.
- If generating is slow, lower the weight of the wishes first.

Some rules can only have 100%, such as the times when a teacher isn't there.

In FET: each constraint has its own weight. After generating, Timetable > Show soft conflicts lists the ones that were broken.
In Timetabler: each finished timetable lists the "soft constraints not fully met".
Forum: 2328

### One rule for all teachers, and another for just one {#both-rules}
A rule for one teacher isn't an exception to the rule for all of them. Both count, so the stricter one wins. With "at most 3 gaps a week" for all teachers and "at most 4" for teacher T1, T1 still gets at most 3.

To allow an exception, take away the rule for all teachers and give each teacher their own.

In FET: Data > All time constraints shows both kinds.
In Timetabler: when you add a rule for a teacher, you can choose several at once, and leave out the ones who are different.
Forum: 1078

### The same rule entered twice {#duplicates}
For most rules this does no harm. For "min days between activities", the weights add up. Two copies at 95% act like one at 99.75%, and three like 99.99%. FET then works very hard to keep a rule you meant as a wish.

This often happens unseen when lessons of several groups must start at the same time, because each group's lessons bring the rule along.

In FET: Advanced > Remove redundant constraints, after adding "same starting time" rules.
In Timetabler: "Remove redundant" on the Time constraints page.

## Generating

### FET says the timetable is impossible. What now? {#impossible}
Some of your rules can't all hold at once. If FET refuses to start, its message names the rule and who it is about, so begin there. If it starts and then gives up:

1. Look at the lesson FET names. The trouble is usually in the rules of its teacher, its class or its room.
2. Do the sums. Does the teacher have more lessons than hours when they are in? Do all science lessons fit in the labs?
3. Undo the last thing you added. If that helps, you have found one of the rules.
4. Otherwise, switch off half of the rules, and generate. If it works, the clash involves a rule in the half you switched off. Switch some back on and go on until few are left.

The rules that most often cause it are:

- at least two hours a day for a teacher who has only one lesson a week
- classes that must always start at the first hour
- part-time teachers who share classes
- lessons that must start at the same time, with teachers who are in on different days

In FET: select constraints in Data > All time constraints and use Deactivate. Nothing is lost, and Activate brings them back.
In Timetabler: the app looks for the clash itself and lists the rules that can't all hold, when it finds them. "Make inactive" in a rule's menu switches it off.
Forum: 6991, 1862

### "Activity has no allowed slot" {#no-slot}
There isn't one hour in the week in which this lesson could take place, even if it were the only one. For example, the teacher is in on Monday and Tuesday, and the class is out on both days.

Compare the times when its teachers and its students are away, the breaks, and the starting times you allowed for it. For a long lesson, check that enough free hours follow each other.

In FET: select the lesson in Data > Activities to see its details and every rule about it.
In Timetabler: check the Unavailable times of its teachers and students, then search for the activity's number on the Time constraints page.
Forum: 1459, 1672

### It places most lessons, then gets stuck {#stuck}
FET places the hardest lessons first. When it can't place one, it moves others out of the way and tries again. So the number of placed lessons goes up and down, and that is normal.

If it always stops at about the same number, treat the timetable as impossible. The lesson after that number is the one to look at. If it gets further each time, it may just need longer.

In FET: stop, and look at "View highest stage timetable". Its message names the lessons that were hard to place.
In Timetabler: when time runs out, "Where FET got stuck" names the lesson to look at first.
Forum: 6301, 5807

### How long should it take? {#slow}
FET's authors say that a complicated timetable usually takes 5 to 20 minutes, and an easy one takes seconds. Very hard ones can take hours.

If yours is slow, try these:

- Mark the times when a class or teacher is never there as not available. This helps FET more than a rule on the number of hours.
- Lower the weight of rules that are only wishes.
- Don't ask for [more lessons than days](#more-than-days), and [remove duplicate rules](#duplicates).
- Divide years into fewer categories.
- Generate several timetables. Some random starts are much luckier than others.

More memory doesn't help. More processor cores help only when you generate several timetables at once.

In FET: Timetable > Generate multiple. Set a time limit for each, and the number of threads.
In Timetabler: set "How many timetables" and the time limit. The default engine is a faster build of FET.
Forum: 5975, 3259

### Why is every timetable different? {#random}
FET makes random choices as it searches, so each run finds another timetable that follows the same rules. The time it takes changes as well: one run may need two minutes and the next one twenty.

You can use this. Generate ten timetables and keep the one that breaks the fewest wishes.

To get the same timetable again, start from the same random seed with the same data.

In FET: Timetable > Generate multiple. The seed is in Settings > Advanced.
In Timetabler: set "How many timetables", and they are listed from best to worst. "Generate again with the same seeds" repeats one.
Forum: 6870, 1892

### It works. How do I make it better? {#better}
Make the rules stricter, a step at a time. If teachers have at most 5 gaps a week, try 4, then 3, and stop when FET can't do it in a reasonable time. A stricter rule doesn't always make generating much slower.

Keep a copy of each version that worked, so you can go back.

In FET: save under a new name with File > Save as before each step.
In Timetabler: History keeps every version, and "Compare timetables" shows which lessons moved.

## Changing a timetable

### Something changed, but I want to keep most of the timetable {#locking}
Lock the lessons that should stay, and generate again. FET keeps a locked lesson at its day, hour and room, and fits the others around it.

1. Start from the timetable you use now, with every lesson locked.
2. Make the change: a new teacher, a new lesson, a new rule.
3. Unlock the lessons it touches, and generate.
4. If that is impossible, unlock some more: the lessons of the same teacher, then those of the same classes.

In FET: open the file whose name ends in "data_and_timetable.fet" from the results folder. In it, everything is locked. Unlock in Timetable > View teachers or View students, or with Timetable > Advanced lock/unlock.
In Timetabler: "Keep this timetable" saves it with every lesson locked. Click a lesson on the Timetable page to unlock it, or drag it to a new time. "Lock or unlock lessons" does many at once.
Forum: 6693, 4799

### I moved one locked lesson, and now it is impossible {#locked-impossible}
The new place probably clashes with something: another locked lesson of the same teacher, class or room, or one of your rules. A locked lesson must still follow every rule at 100%.

Unlock the lessons already at that time, or switch off the rule, and generate again. If the timetable came from an older version of FET, a rule may have become stricter since then, and unlocking everything is the only way.

In FET: a lock is a constraint, "activity preferred starting time", at 100%. You can find it in Data > All time constraints.
In Timetabler: times that a lesson can't go to are greyed out while you drag it.
Forum: 6693

## Getting data in and out

### Can I import my lists from a spreadsheet? {#import}
Yes. Save each sheet as a CSV file. FET reads subjects, activity tags, teachers, years with their groups and subgroups, rooms and buildings, activities, and the times when teachers aren't available. Other rules have to be entered by hand.

To see the layout FET expects, enter two or three rows by hand, export them, and copy that layout.

Import the activities last. If a name is spelled in two ways, such as "T. Smith" and "T Smith", FET takes it for two teachers.

In FET: File > Import, and File > Export.
In Timetabler: "Import CSV" on each data page. You see what would be added before anything changes.
Forum: 6288, 267

### How do I print or share the result? {#share}
FET writes the finished timetables as web pages: one set each for students, teachers, rooms and more. Open them in a browser to print them. You can also put them on a school website, or open them in a spreadsheet program to change the layout.

In FET: they are in the results folder, which you choose in Settings > Output directory and files. Timetable > Print prints them directly.
In Timetabler: "Print all" on the Timetable page prints every week, with your school's name, logo and notes if you like. "Publish" makes a link that anyone can open without signing in.
Forum: 6871, 2248
