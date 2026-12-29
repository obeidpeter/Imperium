import {createWorld} from './simulation.js';
import {ARCHETYPES,FACTION_NAMES} from '../../data/realtime-forces.js';
import {BANDAGES_PER_ENCOUNTER,ITEMS,TRAINING_PATHS} from '../../data/realtime-rules.js';
import {ROMAN_SQUADS} from '../../data/realtime-squads.js';
import {defaultStanding,planDoctrine} from './squad-ai.js';
import {CHAMPION_SIGNATURES} from './path-combat.js';

// Standalone Multi-Theatre Frontier Skirmish & War-Room generator.
// Builds a pure, deterministic WORLD_VERSION 7 real-time world across five
// historical theatres, four enemy factions, and three tactical modes without
// ever mutating the player's primary campaign chronicle or save slot.

export const SKIRMISH_THEATRES=Object.freeze({
  'danube-road':Object.freeze({
    id:'danube-road',name:'Danube Frontier Road',chapter:3,year:'AD 253',
    summary:'Timber road-station and rocky knolls overlooking the frozen northern limes.',
    ground:'grass',defaultWeather:'clear',width:22,height:16,
    buildTerrain(w,h){
      return Array.from({length:h},(_,y)=>Array.from({length:w},(__,x)=>{
        if(y===Math.floor(h/2)||y===Math.floor(h/2)-1)return 'road';
        if((x===6||x===15)&&(y===2||y===3||y===h-3||y===h-4))return 'rock';
        if(x>=10&&x<=12&&y>=2&&y<=4)return 'high';
        return 'grass';
      }));
    }
  }),
  'abritus-marsh':Object.freeze({
    id:'abritus-marsh',name:'Marshes of Abritus',chapter:2,year:'AD 251',
    summary:'Sunken ford and waterlogged causeway where heavy foot lose footing off the road.',
    ground:'marsh',defaultWeather:'mist',width:22,height:16,
    buildTerrain(w,h){
      return Array.from({length:h},(_,y)=>Array.from({length:w},(__,x)=>{
        if(x===10||x===11)return (y>=6&&y<=9)?'ford':'river';
        if(y===7||y===8)return 'road';
        if((x+y)%5===0&&x>3&&x<w-4)return 'marsh';
        return 'grass';
      }));
    }
  }),
  'euphrates-siege':Object.freeze({
    id:'euphrates-siege',name:'Euphrates Approaches',chapter:5,year:'AD 256',
    summary:'Sun-baked ridge, crumbling breastworks, and open sand approaches.',
    ground:'sand',defaultWeather:'dust',width:24,height:16,
    buildTerrain(w,h){
      return Array.from({length:h},(_,y)=>Array.from({length:w},(__,x)=>{
        if(x===12&&(y>=3&&y<=5||y>=10&&y<=12))return 'wall';
        if(y===7||y===8)return 'road';
        if(x>=8&&x<=10&&y<=2)return 'high';
        return 'sand';
      }));
    }
  }),
  'palmyra-avenue':Object.freeze({
    id:'palmyra-avenue',name:'Palmyra Colonnade',chapter:9,year:'AD 272',
    summary:'Paved Syrian avenue flanked by desert sand and tight stone chokepoints.',
    ground:'sand',defaultWeather:'clear',width:24,height:16,
    buildTerrain(w,h){
      return Array.from({length:h},(_,y)=>Array.from({length:w},(__,x)=>{
        if(y>=6&&y<=9)return 'stone';
        if((x===7||x===16)&&(y===4||y===11))return 'rock';
        if(y===2||y===13)return 'road';
        return 'sand';
      }));
    }
  }),
  'aurelian-walls':Object.freeze({
    id:'aurelian-walls',name:'Before Aurelian’s Walls',chapter:12,year:'AD 275',
    summary:'The Via Flaminia before Rome’s rising brick curtain in the decisive contest.',
    ground:'grass',defaultWeather:'clear',width:24,height:16,
    buildTerrain(w,h){
      return Array.from({length:h},(_,y)=>Array.from({length:w},(__,x)=>{
        if(y===7||y===8)return 'road';
        if(x===w-2&&(y<5||y>10))return 'wall';
        if((x===9||x===14)&&(y===3||y===12))return 'high';
        return 'grass';
      }));
    }
  })
});

export const SKIRMISH_FACTIONS=Object.freeze({
  goths:Object.freeze({id:'goths',name:'Gothic Warbands',archetype:'gothic',championId:'champion-crossing',championName:'Gothic War-Leader'}),
  persians:Object.freeze({id:'persians',name:'Sasanian Detachment',archetype:'persian',championId:'champion-wall',championName:'Sasanian Aswaran Champion'}),
  palmyra:Object.freeze({id:'palmyra',name:'Palmyrene Guard',archetype:'palmyrene',championId:'champion-city',championName:'Palmyrene Heavy Captain'}),
  civil:Object.freeze({id:'civil',name:'Claimant Cohorts',archetype:'rival',championId:'champion-guard',championName:'Praetorian Tribune'})
});

export const SKIRMISH_MODES=Object.freeze({
  duel:Object.freeze({id:'duel',name:'Champion Duel',summary:'Test timed guards, counter-ripostes, and path techniques against an enemy champion and guard.'}),
  cohort:Object.freeze({id:'cohort',name:'Cohort Clash',summary:'Command three Roman formations against an opposing force with full adaptive doctrine.'}),
  waves:Object.freeze({id:'waves',name:'Frontier Hold (Waves)',summary:'Hold the crossroads against escalating enemy waves until the relief horn sounds.'})
});

export const SKIRMISH_DOCTRINES=Object.freeze(['adaptive','flank-left','pincer','fix','feint']);

const PATH_LOADOUTS=Object.freeze({
  legionary:{kit:['tunic','hamata','galea','gladius_fine','scutum_rim','ring_belt'],reserveWeapon:'spear',ammo:{pilum:3}},
  explorator:{kit:['tunic','jerkin','galea','spatha_fine','parma_bossed','cingulum'],reserveWeapon:'bow',ammo:{pilum:2,arrow:12}},
  librarius:{kit:['tunic','hamata','galea','ring_sword','scutum_light','ring_belt'],reserveWeapon:'spear',ammo:{pilum:3}}
});

function enemyMember(factionKey,role='infantry'){
  const bank=ARCHETYPES[factionKey]??ARCHETYPES.gothic;
  const pick=(bank[role]??bank.infantry)[0];
  return {name:`${FACTION_NAMES[factionKey]??'Enemy'} ${pick.name}`,attributes:{...pick.attributes},kit:[...pick.kit],ammo:{...(pick.ammo??{})},mounted:!!pick.mounted};
}

function romanMember(role='infantry'){
  const r=ROMAN_SQUADS[role]??ROMAN_SQUADS.infantry;
  return {name:r.name[0].toUpperCase()+r.name.slice(1),attributes:{...r.attributes},kit:[...r.kit],ammo:{...r.ammo},mounted:!!r.mounted};
}

export function createSkirmishWorld({
  theatre='danube-road',
  faction='goths',
  mode='cohort',
  path='legionary',
  difficulty='standard',
  weather=null,
  timeOfDay='day',
  doctrine='adaptive',
  seed=275251
}={}){
  const t=SKIRMISH_THEATRES[theatre]??SKIRMISH_THEATRES['danube-road'];
  const f=SKIRMISH_FACTIONS[faction]??SKIRMISH_FACTIONS.goths;
  const m=SKIRMISH_MODES[mode]??SKIRMISH_MODES.cohort;
  const pKey=Object.hasOwn(TRAINING_PATHS,path)?path:'legionary';
  const loadout=PATH_LOADOUTS[pKey];
  const terrain=t.buildTerrain(t.width,t.height);
  const wMetres=t.width*2.5,hMetres=t.height*2.5,midZ=hMetres/2;
  const resolvedWeather=weather??t.defaultWeather;
  const map={id:`skirmish:${t.id}`,width:t.width,height:t.height,terrain,...(resolvedWeather==='rain'?{rain:true}:{})};

  const heroSpec={
    id:'hero',name:'Tribune Aurelius',side:'player',role:'soldier',path:pKey,trainingPath:pKey,
    attributes:{str:14,agi:13,con:14,per:12,elo:12,auth:13,combat:12,field:10},
    kit:[...loadout.kit],reserveWeapon:loadout.reserveWeapon,
    abilities:['strike','brace','throw_pilum','bind_wounds','scout','shield_bash','rally'],
    ammo:{...loadout.ammo},bandages:BANDAGES_PER_ENCOUNTER,at:[8.5,midZ],face:[1,0],drawn:true
  };
  const actors=[heroSpec];
  const party=[];
  const squads=[];
  const diffScale=difficulty==='veteran'?1.2:difficulty==='story'?.8:1;

  if(m.id==='duel'){
    actors.push({
      id:'varro',name:'Optio Varro',side:'player',role:'companion',
      attributes:{str:13,agi:11,con:14,per:10,combat:10,field:8},
      kit:['tunic','hamata','galea','gladius','scutum'],ammo:{pilum:2},bandages:2,
      at:[7,midZ-2.5],face:[1,0],downs:true,standingPreset:'shieldmate',drawn:true,
      abilities:['strike','brace','throw_pilum','bind_wounds']
    });
    party.push('varro');
    const champSig=CHAMPION_SIGNATURES[f.championId]?f.championId:'champion-crossing';
    const baseEnemy=enemyMember(f.archetype,'guard');
    actors.push({
      id:champSig,name:f.championName,side:'enemy',role:'champion',champion:true,officer:true,
      attributes:{...baseEnemy.attributes,str:Math.round(baseEnemy.attributes.str*diffScale)+2,con:Math.round(baseEnemy.attributes.con*diffScale)+2,combat:baseEnemy.attributes.combat+2},
      kit:[...baseEnemy.kit],ammo:{},at:[wMetres-11,midZ],face:[-1,0],alert:true,aware:['hero'],faction:f.archetype
    });
    const escort=enemyMember(f.archetype,'infantry');
    actors.push({
      id:'skirmish-guard-1',name:`${FACTION_NAMES[f.archetype]??'Enemy'} Guard`,side:'enemy',role:'infantry',
      attributes:escort.attributes,kit:escort.kit,ammo:escort.ammo,at:[wMetres-9,midZ+3.2],face:[-1,0],alert:true,aware:['hero'],faction:f.archetype
    });
  }else{
    const allyRoles=m.id==='waves'?['infantry','archer']:['infantry','infantry','archer'];
    allyRoles.forEach((role,i)=>{
      const z=midZ+(i-(allyRoles.length-1)/2)*6.5;
      squads.push({
        id:`ally-sk-${i+1}`,name:role==='archer'?'Auxiliary Archers':`${['First','Second','Third'][i]} Century`,
        side:'ally',role,faction:'roman',strength:8,maxStrength:8,morale:85,cohesion:85,
        formation:role==='infantry'?'line':null,at:[11,z],face:[1,0],
        member:romanMember(role),standing:defaultStanding(m.id==='waves'?'hold':'clear',role)
      });
    });
    const enemyRoles=m.id==='waves'?['infantry','raider']:['infantry','guard','archer'];
    enemyRoles.forEach((role,i)=>{
      const z=midZ+(i-(enemyRoles.length-1)/2)*7;
      const str=Math.max(4,Math.round(7*diffScale));
      squads.push({
        id:`foe-sk-${i+1}`,name:`${FACTION_NAMES[f.archetype]??'Enemy'} ${role==='archer'?'Archers':role==='guard'?'Shield Guard':role==='raider'?'Raiders':'Warband'}`,
        side:'enemy',role,faction:f.archetype,strength:str,maxStrength:str,morale:80,cohesion:80,
        at:[wMetres-11,z],face:[-1,0],anchor:[wMetres-11,z],member:enemyMember(f.archetype,role)
      });
    });
    const champSig=CHAMPION_SIGNATURES[f.championId]?f.championId:'champion-crossing';
    const baseChamp=enemyMember(f.archetype,'guard');
    actors.push({
      id:champSig,name:f.championName,side:'enemy',role:'champion',champion:true,officer:true,
      attributes:{...baseChamp.attributes,con:baseChamp.attributes.con+2,combat:baseChamp.attributes.combat+2},
      kit:[...baseChamp.kit],ammo:{},at:[wMetres-13.5,midZ],face:[-1,0],alert:true,aware:['hero'],faction:f.archetype
    });
  }

  const goal={x:wMetres/2,z:midZ};
  const waves=m.id==='waves'?[
    {round:4,x:wMetres-5,z:midZ-6,arrived:false,squad:{name:`${FACTION_NAMES[f.archetype]} Vanguard`,side:'enemy',role:'raider',faction:f.archetype,strength:Math.round(6*diffScale),maxStrength:Math.round(6*diffScale),morale:80,cohesion:80,member:enemyMember(f.archetype,'raider')}},
    {round:8,x:wMetres-5,z:midZ+6,arrived:false,squad:{name:`${FACTION_NAMES[f.archetype]} Horse`,side:'enemy',role:'cavalry',faction:f.archetype,strength:Math.round(6*diffScale),maxStrength:Math.round(6*diffScale),morale:82,cohesion:80,member:enemyMember(f.archetype,'cavalry')}},
    {round:12,x:wMetres-6,z:midZ,arrived:false,squad:{name:`${FACTION_NAMES[f.archetype]} Heavy Reserve`,side:'enemy',role:'guard',faction:f.archetype,strength:Math.round(8*diffScale),maxStrength:Math.round(8*diffScale),morale:85,cohesion:82,member:enemyMember(f.archetype,'guard')}}
  ]:[];

  const mission=m.id==='waves'
    ?{mode:'hold',goal,goalTile:{x:Math.floor(t.width/2),y:Math.floor(t.height/2)},points:[{...goal,secured:false}],
      holdRequired:6,heldTicks:0,occupiedTicks:0,radius:6,followRange:14,deadline:16,waves,escorts:[],required:[],defence:100,pressure:0,objectId:null,completed:[]}
    :{mode:'clear',goal,goalTile:{x:Math.floor(t.width/2),y:Math.floor(t.height/2)},points:[],
      holdRequired:0,heldTicks:0,occupiedTicks:0,radius:6,followRange:14,deadline:16,waves:[],escorts:[],required:[],defence:100,pressure:0,objectId:null,completed:[]};

  // Combat ignores unknown gear. Check authored kits before it builds actors, including later waves.
  for(const unit of [...actors,...squads.map(s=>s.member),...waves.map(w=>w.squad.member)]){
    for(const id of [...unit.kit,...(unit.reserveWeapon?[unit.reserveWeapon]:[])]){
      if(!Object.hasOwn(ITEMS,id))throw new Error(`Unknown skirmish item ${id} for ${unit.name}`);
    }
  }
  const world=createWorld({
    map,seed:seed>>>0,actors,controlled:'hero',party,mission,difficulty,weather:resolvedWeather,timeOfDay,
    scale:3,chapter:t.chapter,...(squads.length?{squads,command:3}:{})
  });
  world.title=`Skirmish · ${t.name}`;
  world.encounterId=`skirmish-${t.id}-${m.id}`;
  world.telegraphsEnabled=true;
  world.skirmish={theatre:t.id,faction:f.id,mode:m.id,path:pKey,difficulty,weather:resolvedWeather,timeOfDay,doctrine};
  if(doctrine&&doctrine!=='adaptive'&&SKIRMISH_DOCTRINES.includes(doctrine))world.doctrineOverride=doctrine;
  if(world.squads?.length)planDoctrine(world);

  const encounter={
    id:world.encounterId,kind:'battle',type:'skirmish',chapter:t.chapter,title:world.title,
    objective:m.id==='waves'?`Hold the ${t.name} against escalating ${f.name.toLowerCase()} waves for 6 rounds.`:`Defeat the ${f.name.toLowerCase()} on the ${t.name}.`,
    width:t.width,height:t.height,terrain,weather:resolvedWeather,timeOfDay,units:[],status:'active',turn:1,turnLimit:16,log:[]
  };
  return {world,encounter};
}
