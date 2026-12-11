import json
STYLE = ("\n\nStyle: dark, heavy, oppressive oil painting with visible brush texture, matching the reference images. "
 "Desaturated palette of rust, ochre, soot black and sickly grey-green, one hard rim light from a low burning sky, deep shadows, "
 "drifting smoke, rain or ash and churned earth. Cinematic low camera angle. Gritty and serious, no cartoon, no gore.\n\n"
 "Vertical composition: the subject fills the lower two thirds; the top quarter is darker sky to leave room for a card title. "
 "No text, no letters, no logos, no frame, no border.")
HEAD = "Grimdark painterly card illustration for a WWII Eastern Front strategy card game. Subject: "
SU = " Soviet markings only: red stars, white tactical numbers."
DE = " German markings only: black-and-white Balkenkreuz crosses and tactical numbers; no swastikas or party symbols anywhere."
S = {
 'su': {
  'rifle': "a Soviet rifle company advancing across a muddy field in a long skirmish line, soldiers in pilotka caps and ushanka, greatcoats and SSh-40 helmets, Mosin rifles and PPSh, an officer waving them forward, foreground soldier large and grim.",
  'assault': "Soviet assault engineers in steel cuirasses and helmets storming a ruined building, PPSh submachine guns, satchel charges, one throwing a grenade, dust and fire.",
  'recon': "a Soviet reconnaissance squad in white-and-grey camouflage smocks crawling through a misty birch forest edge, binoculars and PPS submachine guns, cautious and tense.",
  'sapper': "Soviet sappers kneeling in mud laying anti-tank mines and probing with mine detectors beside a half-built timber bridge, coils of barbed wire.",
  'atgun': "a Soviet ZiS-2 57 mm anti-tank gun crew firing from a camouflaged position at the edge of a wood, muzzle blast, crew loading the next round, low gun shield.",
  'aagun': "a Soviet 61-K 37 mm anti-aircraft gun crew firing at the sky, tracer streaks upward, gun crew in helmets turning hand wheels, night-dark smoke.",
  'lighttank': "a Soviet T-70 light tank, small and fast, splashing through a shallow stream at speed in three-quarter view, tank commander's hatch open.",
  'heavytank': "a massive Soviet KV-1 heavy tank grinding over a shattered trench line in three-quarter front view, thick riveted armour scarred by impacts, enormous and menacing.",
  'decoy': "a crude wooden and canvas dummy of a T-34 tank half-hidden under camouflage netting at a forest edge, Soviet soldiers finishing painting it, deceptive and eerie in fog.",
  'mortar': "a Soviet 82 mm BM-37 mortar crew in a shell crater, one soldier dropping a bomb into the tube, ears covered, smoke and flash.",
  'divgun': "a Soviet ZiS-3 76 mm divisional gun firing from a snow-dusted field position, recoil and muzzle flash, crew bracing, empty shell cases in the mud.",
  'howitzer': "a huge Soviet ML-20 152 mm gun-howitzer firing at high elevation, massive recoil and blast cloud, gun crew dwarfed by the barrel, towed tractor nearby.",
  'rocket': "a battery of Soviet BM-13 Katyusha rocket launchers on Studebaker trucks firing a salvo at dusk, streaks of fire and white smoke trails rising into the sky.",
  'fighter': "a Soviet Yak-9 fighter plane banking hard low over a burning battlefield, red stars on the wings and fuselage, propeller blur, dramatic sky.",
  'attackplane': "a Soviet Il-2 Sturmovik ground-attack aircraft roaring low over a road firing rockets, red stars, flak bursts around it, smoke below.",
  'bomber': "a formation of Soviet Pe-2 twin-engine bombers flying through flak, the lead aircraft large in the foreground, red stars on the wings, bombs falling.",
  'reconplane': "a Soviet Po-2 biplane flying low at night above a dark battlefield, moonlight on its wings, red stars, searchlight beams and distant fires below.",
 },
 'de': {
  'rifle': "a German infantry company in field grey uniforms and M40 helmets advancing through a burning wheat field, Kar98k rifles and an MG 42 team, foreground soldier large and grim.",
  'assault': "German assault pioneers storming a ruined factory with MP 40 submachine guns, stick grenades and a flamethrower jet lighting the rubble, dust and fire.",
  'recon': "a German reconnaissance platoon in splinter camouflage smocks with a motorcycle with sidecar and an armoured car in the mist at a forest edge, binoculars raised.",
  'sapper': "German pioneers laying Teller mines and stringing barbed wire in front of a trench line in the rain, crouching low, tense.",
  'atgun': "a German Pak 40 75 mm anti-tank gun crew firing from a camouflaged position among ruins, muzzle blast, crew loading the next round, low angled gun shield.",
  'aagun': "a German Flak 38 20 mm anti-aircraft gun crew in a sandbagged emplacement firing tracers into the sky, crew in helmets, smoke.",
  'lighttank': "a German Panzer 38(t) light tank in dark grey paint racing along a dirt road in three-quarter view, commander in the hatch, dust and smoke.",
  'heavytank': "a massive German Tiger I heavy tank with its long 88 mm gun emerging from smoke in three-quarter front view, Zimmerit-textured armour scarred by hits, enormous and menacing.",
  'decoy': "a crude wooden and canvas dummy of a Panzer IV tank half-hidden under camouflage netting in an orchard, German soldiers finishing it, deceptive and eerie in fog.",
  'mortar': "a German GrW 34 81 mm mortar crew in a shell crater, a soldier dropping a bomb into the tube, ears covered, smoke and flash.",
  'divgun': "a German leFH 18 105 mm field howitzer firing from a field position, recoil and muzzle flash, crew bracing, empty shell cases in the mud.",
  'howitzer': "a huge German sFH 18 150 mm heavy howitzer firing at high elevation, massive recoil and blast cloud, crew dwarfed by the barrel.",
  'rocket': "a German Nebelwerfer 41 six-barrel rocket launcher firing a salvo at dusk, streaks of fire and thick smoke trails, crew taking cover.",
  'fighter': "a German Bf 109 G fighter plane banking hard over a burning battlefield, Balkenkreuz crosses on the wings and fuselage, propeller blur, dramatic sky.",
  'attackplane': "a German Ju 87 Stuka dive bomber plunging in a steep dive with gull wings, bomb released, flak bursts and smoke rising from the ground below.",
  'bomber': "a formation of German He 111 bombers flying through flak, the lead aircraft large in the foreground with its glazed nose, bombs falling.",
  'reconplane': "a German Fw 189 twin-boom reconnaissance aircraft flying slowly above the front line at dawn, glazed cockpit, smoke and fires on the ground below.",
 }}
out=[]
for n,d in S.items():
  for role,subj in d.items():
    out.append({'name':f'card_{n}_{role}','ref':'asset_gFqwMi8Nv28sENFGB7rk2ECt' if n=='su' else 'asset_CPba1ESJ12fe9oxFRTQX93d5',
                'prompt':HEAD+subj+(SU if n=='su' else DE)+STYLE})
json.dump(out,open('prompts.json','w'),ensure_ascii=False,indent=1)
print(len(out))
