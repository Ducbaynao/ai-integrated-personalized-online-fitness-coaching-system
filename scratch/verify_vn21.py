import csv, json, sys
from collections import defaultdict
from decimal import Decimal as D, ROUND_HALF_UP
from pathlib import Path

root = Path(sys.argv[1])
with open('services/backend/src/main/resources/nutrition/vn-fct-2007.csv',encoding='utf8') as source:
    facts = {'VN-FCT-2007:'+row['code']:row for row in csv.DictReader(source)}
history=defaultdict(list)
read=lambda file:(root/file).read_text(encoding="utf8")
for r in json.loads(read('versions.json'),parse_float=D):
    history[r['draft']].append(r)
turns=[json.loads(s) for s in read('case-results.jsonl').splitlines()]
assert len(history)==2 and len(turns) in (28,32)
extended=len(turns)==32
def nutrients(values):
    return dict(zip(['energyKcal','proteinG','carbohydrateG','fatG'],
                    [x.quantize(D('0.01'),rounding=ROUND_HALF_UP) for x in values]))
def plus(left,right):
    return [x+y for x,y in zip(left,right)]
def menu(p):
    return p['nutritionPlan']['days']
def meal(p,d,slot):
    return next(m for m in menu(p)[d]['meals'] if m['mealSlot']==slot)
def first(p):
    return p['days'][dates[0]]['exercises'][0]
for records in history.values():
    records.sort(key=lambda r:r['rev'])
    assert [r['rev'] for r in records]==list(range(1,15 if extended else 13))
    plans={r['rev']:r['payload'] for r in records}
    dates=sorted(plans[2]['days'])
    n=len(dates)
    rows=[r for r in turns if r['case_id']=='VN'+str(n)]
    assert [(r['response'].get('workflowDraftSummary') or {}).get('revision') for r in rows]==[1,2,3,4,5,6,7,8,9,None,10,None,11,12]+([13,14] if extended else [])
    assert all(rows[i]['response']['resultType']=='CLARIFICATION_REQUIRED' for i in (0,9,11))
    target=dates[5 if n==7 else 7]
    assert first(plans[2])['catalogExerciseId']!=first(plans[3])['catalogExerciseId']
    assert first(plans[10])['catalogExerciseId']!=first(plans[11])['catalogExerciseId']
    assert menu(plans[2])==menu(plans[3])
    for rev,grams in [(4,150),(5,180),(6,220),(7,190),(8,210),(9,160),(10,210)]:
        lunch=meal(plans[rev],target,'LUNCH')
        assert [x['quantity'] for x in lunch['items']]==[grams,100]
        assert lunch['items'][0]['catalogSourceRecordVersion']=='VN-FCT-2007:'+('3025' if rev==4 else '3027')
        assert lunch['items'][1]['catalogSourceRecordVersion']=='VN-FCT-2007:4005'
        assert plans[rev]['days']==plans[3]['days']
    assert menu(plans[8])==menu(plans[10])
    assert [i['quantity'] for i in meal(plans[11],target,'BREAKFAST')['items']]==[80,100]
    assert plans[12]['days']==plans[10]['days'] and menu(plans[12])==menu(plans[10])
    if extended:
        mixed=menu(plans[13])[dates[1]]
        dinner=meal(plans[13],dates[1],'DINNER')
        assert not mixed['totalsComplete'] and mixed.get('totals') is None
        assert not dinner['totalsComplete'] and dinner.get('totals') is None
        rice,tomato=dinner['items']
        assert rice['resolutionStatus']=='CUSTOM_REFERENCE' and rice.get('computedNutrients') is None
        assert tomato['resolutionStatus']=='COMPUTED' and tomato['computedNutrients']['energyKcal']==20
        assert menu(plans[14])==menu(plans[12]) and plans[14]['days']==plans[12]['days']
    counts=[0,0,0]
    unknown=[]
    complete=[0,0]
    recipes=set()
    combos=set()
    for rev,p in plans.items():
        if rev==1: continue
        assert p['preferences']==plans[2]['preferences'] and p['validatedRevision']==rev
        assert sorted(menu(p))==dates
        for date,day in menu(p).items():
            if rev==13 and date==dates[1]: continue
            if date!=target:
                assert day['meals']==menu(plans[2])[date]['meals']
            if date!=dates[0]:
                assert p['days'][date]==plans[2]['days'][date]
            total=[D(0)]*4
            day_ok=True
            if rev==2:
                counts[2]+=1
                combos.add(tuple(m['title'] for m in day['meals']))
            for m in day['meals']:
                subtotal=[D(0)]*4
                meal_ok=True
                if rev==2:
                    recipes.add(m['title'])
                    counts[1]+=1
                for item in m['items']:
                    if item['resolutionStatus']=='CUSTOM_REFERENCE':
                        assert item.get('computedNutrients') is None and item.get('catalogFoodId') is None
                        assert item['foodNameQuery'].casefold() not in {x['name'].casefold() for x in facts.values()}
                        meal_ok=day_ok=False
                        if rev==2: unknown.append(item['foodNameQuery'])
                        continue
                    assert item['resolutionStatus']=='COMPUTED' and 'catalogFdcId' not in item
                    f=facts[item['catalogSourceRecordVersion']]
                    assert item['catalogSourceUrl'].endswith('#page='+f['page'])
                    assert item['computedGrams']==item['quantity']
                    v=[D(f[k])*item['quantity']/100 for k in ('kcal','protein','carb','fat')]
                    assert item['computedNutrients']==nutrients(v)
                    subtotal=plus(subtotal,v)
                    if rev==2: counts[0]+=1
                assert m['totalsComplete']==meal_ok
                assert m.get('totals')==(nutrients(subtotal) if meal_ok else None)
                if rev==2 and meal_ok: complete[0]+=1
                total=plus(total,subtotal)
            assert day['totalsComplete']==day_ok
            assert day.get('totals')==(nutrients(total) if day_ok else None) and day['targetComparison']['targetMet'] is None
            if rev==2 and day_ok: complete[1]+=1
    assert counts[0]>0 and f"{complete[1]}/{n} ngày" in rows[1]['response']['assistantMessage']
    print("unknown", unknown, "complete meals and days", complete)
    print('PASS',n,counts,len(recipes),'titles',len(combos),'menus', [r['latency_ms'] for r in rows])
    print(first(plans[2])['displayName'],'->',first(plans[3])['displayName'],'->',first(plans[11])['displayName'])
assert json.loads(read('db-mutation-check.json'))['row_counts_unchanged_in_checked_tables']
