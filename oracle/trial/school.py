"""A school's file, for the scripts here that add constraints to one:  School(IN, SEED), then `add`, then `write(OUT)`.

Everything that they add is chosen by chance from the seed."""
import random
import re

FIELDS = ('Id', 'Activity_Group_Id', 'Teacher', 'Students', 'Subject', 'Duration')


class School:
    def __init__(self, path, seed):
        self.text = open(path, encoding='utf-8').read()
        self.rnd = random.Random(seed)
        self.acts = []
        for a in re.findall(r'<Activity>.*?</Activity>', self.text, re.S):
            if '<Active>true</Active>' in a:
                self.acts.append({t: (re.search(r'<%s>(.*?)</%s>' % (t, t), a) or [None, ''])[1] for t in FIELDS})
                self.acts[-1]['Tags'] = re.findall(r'<Activity_Tag>(.*?)</Activity_Tag>', a)
        self.teachers = sorted({a['Teacher'] for a in self.acts if a['Teacher']})
        self.classes = sorted({a['Students'] for a in self.acts if a['Students']})
        self.days, self.hours = (re.findall(r'<%s>\s*<Name>(.*?)</Name>' % tag, self.text) for tag in ('Day', 'Hour'))
        self.out = []

    def add(self, kind, weight, inner):
        self.out.append('<Constraint%s><Weight_Percentage>%s</Weight_Percentage>%s<Active>true</Active><Comments></Comments></Constraint%s>'
                        % (kind, weight, inner, kind))

    def weight(self):
        """Mostly 100%, and sometimes below 80%, from where the original's initial order leaves it out."""
        return self.rnd.choice(['100', '100', '100', '95', '85', '70', '40', '10'])

    def some(self, count, same=None):
        """`count` different activities, or fewer if there aren't so many: of one teacher or class, a mixture, or parts of a split one."""
        a = self.rnd.choice(self.acts)
        key = self.rnd.choice(['Teacher', 'Students', 'Students', 'Activity_Group_Id', None])
        others = [b for b in self.acts if b is not a and (key is None or b[key] == a[key]) and (same is None or b[same] == a[same])]
        if key == 'Activity_Group_Id' and a[key] == '0':
            others = [b for b in others if b['Students'] == a['Students']]
        return [a] + self.rnd.sample(others, min(len(others), count - 1))

    def free(self):
        """Takes the limits on gaps, hours and days away, so that a slot draws numbers only for what is added."""
        self.text = re.sub(r'<Constraint(\w*(?:Gaps|Hours|Days|Beginnings)\w*)>(?:(?!</Constraint).)*</Constraint\1>',
                           lambda m: m.group(0) if m.group(1).startswith('MinDaysBetween') else '', self.text, flags=re.S)

    def write(self, path):
        self.rnd.shuffle(self.out)
        assert self.text.count('</Time_Constraints_List>') == 1
        text = self.text.replace('</Time_Constraints_List>', ''.join(self.out) + '</Time_Constraints_List>')
        open(path, 'w', encoding='utf-8').write(text)
