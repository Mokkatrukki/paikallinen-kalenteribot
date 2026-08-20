// Ajon kantakahva tooleille.
//
// Toolit EIVÄT avaa kantaa itse. Sama virhe korjattiin jo T15:ssä agenttipuolella: kun
// moduuli hankki datan omasta lähteestään, kutsuja jolla oli oma kahva (`:memory:`-testit,
// evalit) sai tyhjän kannan eikä mikään kaatunut — tulos vain oli hiljaa väärä. Sama data
// kahdesta lähteestä on aina bugi odottamassa.
//
// Kanta avataan silti vain `src/kanta.ts`:n kautta (SPEC §V6); tämä moduuli vain säilöö
// kahvan, se ei luo yhteyttä ohi `avaaKanta()`:n.
import { avaaKanta } from './kanta.ts';

type Kanta = ReturnType<typeof avaaKanta>;

let nykyinen: Kanta | null = null;

/** Asettaa ajon kannan. Testit ja CLI kutsuvat tätä; tooli ei koskaan. */
export function asetaKanta(db: Kanta | null): void {
	nykyinen = db;
	// Ajon kulkutila nollautuu kannan vaihtuessa: `ajaViesti` asettaa kannan jokaisen viestin
	// alussa, joten edellisen viestin vastaamaton kysymys ei saa oikeuttaa seuraavaa kirjoitusta.
	vastaamatonKysymys = false;
	vastattuKysymys = false;
	ihmisenOdotus = 0;
	toistuvatKutsut.clear();
	toolinKutsut.clear();
}

/**
 * Ajon kanta. Jos mitään ei ole asetettu, avataan oletuspolun kanta kerran ja pidetään se —
 * `flue run` ilman kutsujaa toimii, eikä jokainen tool-kutsu avaa omaa yhteyttään.
 */
export function haeKanta(): Kanta {
	if (!nykyinen) nykyinen = avaaKanta();
	return nykyinen;
}

// ─────────────────── Ajon kulku: kysyttiinkö, ja jäikö vastaamatta ───────────────────
//
// Käyttäjän päätös 2026-08-19 (§B23): kun aika ja asia ovat varmoja mutta henkilö jää auki,
// tapahtuma kirjataan ilman henkilöä. Se on **varasuunnitelma vastaamattomalle kysymykselle,
// ei oikotie sen ohi** — ja juuri oikotienä malli sitä käytti: T13:n kysymysmittari putosi
// 9/9 → 3/9 ja tallennus 9/9 → 6/9, koska kysymättä jättäminen tuotti hyväksytyn lopputuloksen.
//
// Promptikorjaus ja toolikuvauksen korjaus mitattiin **molemmat riittämättömiksi** (kolme ajoa,
// identtinen 3/9) ennen kuin tämä lippu lisättiin — se on projektin oma järjestys: prompti →
// toolin muoto → mekanismi → koodiportti.
let vastaamatonKysymys = false;

/** `kysy_ihmiselta` merkitsee tämän kun ihminen ei vastannut. */
export function merkitseVastaamatonKysymys(): void {
	vastaamatonKysymys = true;
}

// ─────────────────── Ajon kulku: saatiinko ihmiseltä vastaus ───────────────────
//
// Nimimuoto on **identiteettitietoa**: se sanoo että sana X tarkoittaa henkilöä Y. Sellaista
// tietoa ei ole viestissä — se tulee ihmiseltä. Mitattu 2026-08-19 (§B21): ilman tätä ehtoa
// malli päättelee nimimuotoja äänneasusta (koulun järjestelmän nimi tulkittiin perheenjäsenen
// kirjoitusvirheeksi, ja seuraavaksi malli keksi muodon jota viestissä ei ollut lainkaan) ja
// kirjoittaa ne pysyvästi perhetietoon.
//
// **Miksi ehto eikä pelkkä ohje:** portaikko prompti → toolikuvaus → argumenttikohtainen
// toistoportti → heitto → työkalukohtainen katto käytiin läpi ja **jokainen mitattiin
// riittämättömäksi**. Viimeisimmässä katto laukesi 150 kertaa yhdessä ajossa ja malli jatkoi
// kutsumista aikarajaan asti: mikään toolin *vastaus* ei pysäytä mallia joka on jo päättänyt.
// Siksi ehto estää tilaan **joutumisen** eikä yritä keskeyttää sitä jälkikäteen.
//
// Ehto ei arvostele nimimuodon sisältöä (§C3) — se vaatii että silmukka on kuljettu, aivan
// kuten §V13 vaatii henkilöttömälle tapahtumalle esitetyn kysymyksen.
let vastattuKysymys = false;

/** `kysy_ihmiselta` merkitsee tämän kun ihminen vastasi. */
export function merkitseVastattuKysymys(): void {
	vastattuKysymys = true;
}

/** Onko tässä ajossa saatu ihmiseltä vastaus? */
export function onVastattuKysymys(): boolean {
	return vastattuKysymys;
}

/** Onko tässä ajossa kysytty ilman että vastausta tuli? */
export function onVastaamatonKysymys(): boolean {
	return vastaamatonKysymys;
}

// ─────────────────── Ajon kulku: toistuva hyödytön kutsu ───────────────────
//
// Toolivetoinen agentti voi jäädä kutsumaan samaa kirjoitustoolia samoilla argumenteilla
// loputtomiin. Mitattu §B21:ssä kolmessa vaiheessa, ja **jokainen kevyempi keino kokeiltiin
// ensin ja mitattiin riittämättömäksi**:
//
//  1. Toolikuvaus kertoi jo että `lisattiin:false` on onnistuminen → 56 identtistä kutsua.
//  2. Vastausmuoto muutettiin nimetyksi tilaksi (`oli-jo-tallessa` + `seuraavaksi`-ohje) →
//     korjasi identtisen toiston, mutta malli alkoi varioida argumenttia (`Wilma`→`Wimma`)
//     ja jäi toistamaan sitä: 4/4 ajoa aikarajaan, 134 kutsua.
//  3. Prompti ja toolikuvaus kielsivät nimimuodon keksimisen äänneasusta → 3/4 ajoa puhtaita,
//     mutta neljäs jäi toistamaan keksittyä muotoa (`uppin`) 28+ kertaa.
//
// Portti on tarkoituksella kapea eikä arvostele mallin tulkintaa (§C3): se **ei** kiellä
// keksittyä nimimuotoa eikä toista kirjoitusta. Se kieltää vain sen mikä on rakenteellisesti
// hyödytöntä — **kolmas kutsu samaan tooliin samoilla argumenteilla samassa ajossa**. Kaksi
// ensimmäistä sallitaan, koska toinen on kelvollinen idempotenssitarkistus; kolmas ei voi
// muuttaa mitään, joten sen salliminen tarkoittaa vain että ajo ei pääty.
//
// Hylkäyksen syy on mallille luettava ohje eikä pelkkä este (§R56).
const KUTSURAJA = 2;
/**
 * Saman työkalun kutsujen yläraja yhdessä ajossa **argumenteista riippumatta**.
 *
 * Mitattu 2026-08-19: pelkkä argumenttikohtainen raja ei riitä, koska malli **kiertää sen
 * varioimalla argumenttia**. Kun `muoto: "Wilma"` suljettiin, se keksi `"Wimma"`, sitten
 * `"ympin"` — jokainen uusi arvo sai tuoreen kahden kutsun budjetin, ja yksi ajo tuotti 105
 * nimimuotokutsua. Heitto päätyi mallille (85 virhetulosta) eikä muuttanut mitään.
 *
 * Perhetiedon kirjoituksia tarvitaan aidosti muutama viestiä kohti (mitattu enimmillään 2).
 * Kahdeksan on väljä katto jonka alle jokainen kelvollinen ajo mahtuu — se ei arvostele
 * yhtäkään yksittäistä kutsua (§C3), vaan toteaa ettei mikään viesti tarvitse niitä kymmeniä.
 */
const TOOLIRAJA = 8;
const toistuvatKutsut = new Map<string, number>();
const toolinKutsut = new Map<string, number>();

/**
 * Kirjaa yhden toolikutsun ja kertoo onko se hyödytön toisto. Palauttaa `null` kun kutsu saa
 * mennä läpi, tai luettavan syyn kun sama kutsu on jo tehty {@link KUTSURAJA} kertaa.
 */
export type PortinVerdikti = {
	syy: string;
	/**
	 * Tosi kun työkalu on kulutettu loppuun (`TOOLIRAJA`) — ajo on silloin todistettavasti
	 * jumissa eikä yksikään lisäkutsu voi enää auttaa, joten tooli päättää vuoron
	 * (`terminate`). Epätosi kun kyse on saman kutsun toistosta: siitä malli voi vielä toipua ja
	 * tehdä oikean työn, ja ajon lopettaminen veisi tapahtumat jotka olisivat vielä syntymässä.
	 * Mitattu 2026-08-19: `terminate` heti ensimmäisestä hylkäyksestä lopetti ajon 1,1 s:ssa ja
	 * tuotti 0 tapahtumaa — halvempi kuin aikaraja, muttei parempi.
	 */
	lopeta: boolean;
};

export function kirjaaKutsu(tooli: string, argumentit: unknown): PortinVerdikti | null {
	const yhteensa = (toolinKutsut.get(tooli) ?? 0) + 1;
	toolinKutsut.set(tooli, yhteensa);
	if (yhteensa > TOOLIRAJA) {
		return {
			lopeta: true,
			syy:
				`Työkalu ${tooli} on suljettu tältä ajolta kokonaan: kutsuit sitä jo ${TOOLIRAJA} kertaa. ` +
				'Yksikään viesti ei tarvitse niin montaa perhetiedon kirjoitusta, joten jokin on mennyt ' +
				'väärin — todennäköisesti yrität tallentaa jotain mikä ei ole perheenjäsenen tieto. ' +
				'Lopeta yrittäminen: luo tapahtumat ja kerro lopuksi mitä teit.',
		};
	}

	const avain = `${tooli}|${JSON.stringify(argumentit)}`;
	const n = (toistuvatKutsut.get(avain) ?? 0) + 1;
	toistuvatKutsut.set(avain, n);
	if (n <= KUTSURAJA) return null;
	return {
		lopeta: false,
		syy:
			`Työkalu ${tooli} on suljettu tältä ajolta näillä argumenteilla: kutsuit sitä jo ` +
			`${KUTSURAJA} kertaa täsmälleen samoilla arvoilla. Tieto on tallessa eikä uusi yritys ` +
			'muuta mitään. Tämä kutsu EI onnistu enää koskaan tässä ajossa — lopeta yrittäminen ja ' +
			'siirry seuraavaan vaiheeseen: luo tapahtumat ja kerro lopuksi mitä teit.',
	};
}

// ─────────────────── Ajon kulku: paljonko odotettiin ihmistä ───────────────────
//
// Agentin aikaraja (`AGENTTI_AIKAKATKAISU_MS`) on olemassa silmukkaan jäänyttä ajoa vastaan —
// se mittaa **koneen** työtä. Ihmisen miettimisaika ei ole silmukka: T28:n sivukanavassa
// kysymys voi odottaa vastausta minuutteja, ja mitattuna 2026-08-19 tuo odotus söi koko rajan
// (ajo kaatui 180 s:iin sekunteja vastauksen jälkeen, tapahtumaa ei syntynyt). Siksi odotettu
// aika kirjataan tänne ja aikaraja siirtyy sen verran eteenpäin.
let ihmisenOdotus = 0;

/** `kysy_ihmiselta` kirjaa tähän kuinka kauan ihmistä odotettiin. */
export function lisaaIhmisenOdotus(ms: number): void {
	ihmisenOdotus += Math.max(0, ms);
}

/** Kuinka kauan tässä ajossa on yhteensä odotettu ihmistä. */
export function ihmisenOdotusMs(): number {
	return ihmisenOdotus;
}
