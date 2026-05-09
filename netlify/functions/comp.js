exports.handler = async function(event) {
  if (event.httpMethod === 'OPTIONS') {
    return {
      statusCode: 200,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Allow-Methods': 'POST, OPTIONS'
      },
      body: ''
    };
  }

  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: 'Method not allowed' };
  }

  const POKETRACE_KEY = process.env.POKETRACE_API_KEY;
  const headers = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*'
  };

  try {
    const { search, set } = JSON.parse(event.body);
    if (!search) return { statusCode: 400, headers, body: JSON.stringify({ error: 'Missing search term' }) };

    // Search for the card
    const query = encodeURIComponent(search + (set ? ' ' + set : ''));
    const searchRes = await fetch(
      `https://api.poketrace.com/v1/cards?search=${query}&market=US&limit=5&product_type=single`,
      { headers: { 'X-API-Key': POKETRACE_KEY } }
    );

    if (!searchRes.ok) {
      const err = await searchRes.text();
      return { statusCode: searchRes.status, headers, body: JSON.stringify({ error: 'PokeTrace search failed: ' + err }) };
    }

    const searchData = await searchRes.json();
    const results = searchData.data || [];

    if (results.length === 0) {
      return { statusCode: 404, headers, body: JSON.stringify({ error: 'No cards found for: ' + search }) };
    }

    // Get the best match — first result
    const card = results[0];

    // Fetch full card details with prices
    const detailRes = await fetch(
      `https://api.poketrace.com/v1/cards/${card.id}`,
      { headers: { 'X-API-Key': POKETRACE_KEY } }
    );

    const detailData = await detailRes.json();
    const d = detailData.data || card;

    const prices = d.prices || {};
    const ebayNM   = prices.ebay?.NEAR_MINT || {};
    const tcgNM    = prices.tcgplayer?.NEAR_MINT || {};
    const ebayLP   = prices.ebay?.LIGHTLY_PLAYED || {};
    const ebayMP   = prices.ebay?.MODERATELY_PLAYED || {};
    const ebayHP   = prices.ebay?.HEAVILY_PLAYED || {};
    const ebayDMG  = prices.ebay?.DAMAGED || {};

    // Graded prices
    const ebayPSA10 = prices.ebay?.PSA_10 || {};
    const ebayPSA9  = prices.ebay?.PSA_9  || {};
    const ebayBGS95 = prices.ebay?.BGS_9_5 || {};
    const ebayBGS9  = prices.ebay?.BGS_9  || {};
    const ebayCGC10 = prices.ebay?.CGC_10 || {};
    const ebayCGC95 = prices.ebay?.CGC_9_5 || {};

    // Build trend from avg30d vs avg7d
    const nmAvg = ebayNM.avg || tcgNM.avg || 0;
    const avg30 = ebayNM.avg30d || tcgNM.avg30d || nmAvg;
    const avg7  = ebayNM.avg7d  || tcgNM.avg7d  || nmAvg;
    let trend = 'stable', trendPct = 0;
    if (avg30 > 0) {
      trendPct = ((avg7 - avg30) / avg30 * 100);
      if (trendPct >  3) trend = 'up';
      if (trendPct < -3) trend = 'down';
    }

    const response = {
      card_name:    d.name + (d.cardNumber ? ' #' + d.cardNumber : ''),
      set:          d.set?.name || null,
      set_slug:     d.set?.slug || null,
      variant:      d.variant  || null,
      rarity:       d.rarity   || null,
      last_updated: d.lastUpdated || null,
      has_graded:   d.hasGraded || false,
      // Raw prices
      raw: {
        near_mint:         { ebay: ebayNM, tcgplayer: tcgNM },
        lightly_played:    { ebay: ebayLP },
        moderately_played: { ebay: ebayMP },
        heavily_played:    { ebay: ebayHP },
        damaged:           { ebay: ebayDMG },
      },
      // Graded prices
      graded: {
        psa_10: ebayPSA10,
        psa_9:  ebayPSA9,
        bgs_9_5: ebayBGS95,
        bgs_9:  ebayBGS9,
        cgc_10: ebayCGC10,
        cgc_9_5: ebayCGC95,
      },
      // Convenience fields for the UI
      market_avg:         nmAvg,
      tcgplayer_recent:   tcgNM.avg || null,
      ebay_recent:        ebayNM.avg || null,
      low:                Math.min(ebayNM.low || 9999, tcgNM.low || 9999) === 9999 ? 0 : Math.min(ebayNM.low || 9999, tcgNM.low || 9999),
      high:               Math.max(ebayNM.high || 0, tcgNM.high || 0),
      num_sales:          (ebayNM.saleCount || 0) + (tcgNM.saleCount || 0),
      trend:              trend,
      trend_pct:          Math.round(trendPct * 10) / 10,
      all_results:        results.slice(0, 5).map(function(r){ return { id: r.id, name: r.name, set: r.set?.name, number: r.cardNumber }; })
    };

    return { statusCode: 200, headers, body: JSON.stringify(response) };

  } catch (e) {
    return { statusCode: 500, headers, body: JSON.stringify({ error: e.message }) };
  }
};
