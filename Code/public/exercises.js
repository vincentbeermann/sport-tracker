// Exercise library for the circuit: equipment, coaching cues and an optional
// animation key. Animation keys map to CSS classes in style.css (.anim-<key>);
// null means no animation.

window.EXERCISES = {
  'KB Swing': {
    gear: 'Kettlebell',
    cues: [
      'Hüft-Hinge, kein Squat: Hüfte weit nach hinten',
      'Hüfte explosiv strecken, die Arme sind nur Seile',
      'Oben Glutes und Bauch fest, Kettlebell bis Brusthöhe',
      'Rücken neutral, Kettlebell nah am Körper durchschwingen',
    ],
    anim: 'deadlift',
  },
  'Ring Row': {
    gear: 'Ringe',
    cues: [
      'Körper als Brett: Bauch und Glutes fest',
      'Schulterblätter zuerst zurück und runter',
      'Ringe zum unteren Rippenbogen ziehen',
      'Füße weiter nach vorn macht es schwerer',
    ],
    anim: 'row',
  },
  'Goblet Squat': {
    gear: 'Kettlebell',
    cues: [
      'Kettlebell eng vor der Brust, Ellenbogen unten',
      'Brust hoch, Knie tracken über die Zehenspitzen',
      'Volle Tiefe, Ellenbogen zwischen die Knie',
      'Über den ganzen Fuß hochdrücken',
    ],
    anim: 'squat',
  },
  'Ring Push-up': {
    gear: 'Ringe',
    cues: [
      'Ringe knapp über dem Boden, Körper als Brett',
      'Ringe eng am Körper führen, Ellenbogen nicht ausstellen',
      'Brust zwischen die Ringe absenken',
      'Oben Arme ganz strecken, Ringe ruhig halten',
    ],
    anim: null,
  },
  'Dead Hang': {
    gear: 'Hangboard',
    cues: [
      'Große Griffe, offene Hand',
      'Schultern aktiv: Schulterblätter leicht nach unten ziehen',
      'Arme lang, Bauch fest, nicht schwingen',
      'Geht der Griff auf: absteigen, kurz schütteln, wieder ran',
    ],
    anim: null,
  },
  'KB Clean & Press': {
    gear: 'Kettlebell',
    sides: true, // one side per half, a double tone marks the change
    cues: [
      'Clean: Kettlebell eng am Körper hochführen, weich in die Rack-Position',
      'Handgelenk gerade, Ellenbogen am Körper',
      'Press: Glutes und Bauch fest, senkrecht nach oben drücken',
      'Beim Doppelton die Seite wechseln',
    ],
    anim: 'press',
  },
};

// The circuit: every exercise back to back, then a rest, then the next round.
// Agreed with Vincent on 2026-12-29. Rounds and times are start values; the
// start screen changes them and remembers the choice on the device.
window.CIRCUIT = {
  exercises: [
    'KB Swing',
    'Ring Row',
    'Goblet Squat',
    'Ring Push-up',
    'Dead Hang',
    'KB Clean & Press',
  ],
  defaults: { rounds: 3, workS: 40, changeS: 15, restS: 120 },
  leadS: 10, // countdown before the first exercise
};
