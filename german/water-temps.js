/* TAsF (German's version) – monthly sea surface temp climatology (°C, Jan..Dec)
 * and faithful destination videos metadata.
 * If forecast.js ever provides a live daily waterTempC, app.js prefers that automatically. */
(function () {
  'use strict';

  // [Jan, Feb, Mar, Apr, May, Jun, Jul, Aug, Sep, Oct, Nov, Dec] in °C
  window.TASF_WATER_TEMPS = {
    peniche:         [15, 14, 15, 15, 16, 17, 18, 19, 19, 18, 17, 16],
    nazare:          [15, 14, 14, 15, 16, 17, 18, 19, 19, 18, 16, 15],
    algarve_west:    [16, 15, 16, 16, 17, 18, 19, 20, 20, 19, 18, 17],
    algarve_south:   [16, 16, 16, 17, 18, 20, 21, 22, 21, 20, 18, 17],
    basque:          [13, 12, 12, 13, 15, 18, 21, 22, 21, 18, 16, 14],
    hossegor:        [13, 12, 12, 13, 15, 18, 21, 22, 21, 18, 15, 14],
    canaries:        [19, 19, 19, 19, 20, 21, 22, 23, 23, 23, 21, 20],
    cornwall:        [10, 9,  9,  10, 12, 14, 16, 17, 16, 15, 13, 11],
    ireland:         [9,  8,  8,  9,  11, 13, 15, 15, 15, 13, 11, 10],
    clare:           [9,  9,  9,  10, 12, 14, 16, 16, 15, 14, 12, 10],
    scotland:        [8,  7,  7,  8,  9,  11, 13, 13, 13, 12, 10, 9],
    iceland:         [5,  4,  4,  5,  7,  9,  11, 11, 10, 8,  6,  5],
    morocco:         [17, 17, 17, 18, 19, 20, 21, 22, 22, 21, 19, 18],
    dakar_north:     [20, 19, 19, 20, 22, 25, 27, 28, 28, 27, 25, 22],
    dakar_south:     [20, 19, 19, 20, 22, 25, 27, 28, 28, 27, 25, 22],
    namibia:         [17, 18, 17, 16, 15, 14, 13, 13, 13, 14, 15, 16],
    jbay:            [21, 21, 20, 19, 18, 17, 16, 16, 17, 18, 19, 20],
    mozambique:      [27, 27, 27, 26, 25, 23, 22, 22, 23, 24, 25, 26],
    maldives_male:   [28, 28, 29, 29, 29, 29, 28, 28, 28, 28, 28, 28],
    maldives_south:  [28, 28, 29, 29, 29, 29, 28, 28, 28, 28, 28, 28],
    srilanka_s:      [28, 28, 29, 29, 29, 28, 28, 28, 28, 28, 28, 28],
    arugam:          [27, 27, 28, 29, 29, 28, 28, 28, 28, 28, 28, 27],
    bali_bukit:      [29, 29, 29, 29, 28, 27, 26, 26, 26, 27, 28, 29],
    bali_east:       [29, 29, 29, 29, 28, 27, 26, 26, 27, 28, 29, 29],
    gland:           [29, 29, 29, 28, 28, 27, 26, 26, 26, 27, 28, 29],
    lombok:          [29, 29, 29, 28, 28, 27, 26, 26, 26, 27, 28, 29],
    sumbawa:         [29, 29, 29, 28, 28, 27, 26, 26, 26, 27, 28, 29],
    mentawai:        [29, 29, 29, 29, 29, 29, 29, 29, 29, 29, 29, 29],
    siargao:         [27, 27, 28, 29, 29, 29, 29, 29, 29, 29, 28, 28],
    japan:           [15, 14, 15, 17, 19, 22, 24, 26, 25, 22, 19, 17],
    goldcoast:       [26, 26, 26, 24, 23, 21, 20, 20, 21, 22, 24, 25],
    margaret:        [21, 21, 21, 20, 19, 18, 17, 17, 17, 18, 19, 20],
    raglan:          [21, 21, 20, 19, 17, 15, 14, 14, 14, 15, 17, 19],
    fiji_mamanuca:   [28, 28, 28, 28, 27, 26, 25, 25, 25, 26, 27, 28],
    fiji_coral:      [28, 28, 28, 28, 27, 26, 25, 25, 25, 26, 27, 28],
    tahiti:          [28, 28, 28, 28, 27, 26, 26, 25, 26, 26, 27, 28],
    northshore:      [24, 24, 24, 24, 25, 26, 26, 27, 27, 26, 25, 24],
    waikiki:         [24, 24, 24, 24, 25, 26, 26, 27, 27, 26, 25, 24],
    jaws:            [24, 24, 24, 24, 25, 26, 26, 27, 27, 26, 25, 24],
    maui:            [24, 24, 24, 24, 25, 26, 26, 27, 27, 26, 25, 24],
    norcal:          [12, 12, 12, 12, 12, 13, 14, 14, 15, 14, 13, 12],
    sandiego:        [15, 15, 15, 16, 17, 19, 20, 21, 21, 19, 17, 16],
    trestles:        [15, 15, 15, 16, 17, 19, 20, 21, 20, 19, 17, 16],
    puertoescondido: [27, 27, 27, 28, 29, 29, 29, 29, 29, 29, 28, 28],
    sayulita:        [24, 23, 23, 24, 26, 28, 29, 29, 29, 29, 27, 25],
    rincon:          [26, 26, 26, 27, 27, 28, 28, 29, 29, 29, 28, 27],
    barbados:        [27, 27, 27, 27, 28, 28, 28, 29, 29, 29, 28, 27],
    costarica:       [28, 28, 28, 29, 29, 28, 28, 28, 28, 28, 28, 28],
    nicaragua:       [27, 26, 26, 27, 28, 28, 28, 28, 28, 28, 28, 27],
    elsalvador:      [28, 28, 28, 29, 29, 29, 29, 29, 29, 29, 28, 28],
    peru:            [21, 22, 22, 21, 19, 18, 17, 17, 17, 17, 18, 20],
    chile:           [16, 16, 15, 14, 14, 13, 12, 12, 12, 13, 14, 15],
    brazil:          [25, 25, 24, 23, 21, 19, 18, 18, 18, 20, 22, 24]
  };

  // Water gear tier from temperature in °C
  // >= 23: warm (swimsuit), 19..22: mild (shorty), 13..18: cold (full wetsuit), < 13: very_cold (hood + booties + gloves)
  window.TASF_WATER_GEAR = function (tempC) {
    if (tempC >= 23) return { key: 'warm', tempC };
    if (tempC >= 19) return { key: 'mild', tempC };
    if (tempC >= 13) return { key: 'cold', tempC };
    return { key: 'very_cold', tempC };
  };

  // 2 example 45s REAL-footage destination videos for review (Mixkit Stock Video Free License)
  window.TASF_DEST_VIDEOS = {
    bali_bukit: {
      src: '../assets/video/dest-bali_bukit.mp4',
      poster: '../assets/video/dest-bali_bukit.jpg',
      duration: '45s',
      label: { en: 'Bali · Uluwatu cliffs, waves, culture & food (45s)', es: 'Bali · Acantilados de Uluwatu, olas, cultura y comida (45s)' },
      credit: { en: 'Real footage: Mixkit Free License (Bali & Indian Ocean surf)', es: 'Metraje real: Mixkit Free License (Bali y surf en el Índico)' }
    },
    basque: {
      src: '../assets/video/dest-basque.mp4',
      poster: '../assets/video/dest-basque.jpg',
      duration: '45s',
      label: { en: 'Basque Country · Atlantic waves, coast & pintxos (45s)', es: 'País Vasco · Olas atlánticas, costa y pintxos (45s)' },
      credit: { en: 'Real footage: Mixkit Free License (Northern Spain & Atlantic surf)', es: 'Metraje real: Mixkit Free License (Norte de España y surf atlántico)' }
    }
  };

  // Real freely licensed photo/video backdrops for full-screen visual Matches
  window.TASF_MATCH_MEDIA = function (d) {
    if (window.TASF_DEST_VIDEOS[d.id]) {
      const v = window.TASF_DEST_VIDEOS[d.id];
      return { type: 'video', src: v.src, poster: v.poster, credit: v.credit };
    }
    const tags = d.tags || [];
    const lat = Math.abs(d.lat || 0);
    let img = '../assets/img/matches/sunset-bay.jpg';
    if (d.id === 'nazare' || d.id === 'jaws' || d.id === 'norcal' || d.id === 'ireland') img = '../assets/img/matches/big-wave.jpg';
    else if (lat < 18 && (tags.includes('boat') || tags.includes('bucket'))) img = '../assets/img/matches/tropical-reef.jpg';
    else if (lat < 24) img = '../assets/img/matches/warm-beach.jpg';
    else if (tags.includes('cold') || lat > 42) img = '../assets/img/matches/europe-coast.jpg';
    else img = '../assets/img/matches/atlantic-point.jpg';
    return {
      type: 'image',
      src: img,
      credit: { en: 'Photo: Mixkit Free License', es: 'Foto: Mixkit Free License' }
    };
  };
})();
