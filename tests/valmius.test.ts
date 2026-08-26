// Valmiustarkistuksen oma testi (SPEC V7 §T75, §V55). Ajaa skriptin alaprosessina puhtaalla
// ympäristöllä: ei lähetä magic-paketteja, ei koske prod-kantaan eikä lue tämän koneen `.env`:iä.
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const SKRIPTI = resolve('scripts/tarkista-valmius.mjs');

/**
 * Ympäristö rakennetaan tyhjästä eikä perityn `process.env`:n päältä: peritty ympäristö tekisi
 * testistä koneriippuvaisen — vihreä siellä missä `.env` on ladattu, punainen muualla.
 */
function aja(env: Record<string, string>, ...argumentit: string[]) {
	// `--env /dev/null`: muuten testi lukisi tämän koneen `/etc/kalenteri/env`:in ja olisi
	// vihreä väärästä syystä juuri käyttöönottokontissa, jossa se eniten merkitsee.
	return spawnSync(process.execPath, [SKRIPTI, '--env', '/dev/null', ...argumentit], {
		encoding: 'utf8',
		env: { PATH: process.env.PATH ?? '', ...env },
	});
}

const TAYSI = {
	ISOMANKELI_MAC: 'aa:bb:cc:dd:ee:ff',
	WOL_BROADCAST: '255.255.255.255',
	LLAMA_URL: 'http://127.0.0.1:8080/v1',
	GOOGLE_TARGET_CALENDAR_ID: 'kohde@group.calendar.google.com',
};

describe('käyttöönoton valmiustarkistus', () => {
	it('on vihreä kun kaikki on asetettu', () => {
		const r = aja(TAYSI);
		expect(r.status).toBe(0);
		expect(r.stdout).toContain('Valmius ok');
	});

	// §R211:n ydin: puuttuva MAC oli hiljainen katkos. Tarkistuksen on nimettävä **seuraus**,
	// ei vain muuttujaa — "ISOMANKELI_MAC puuttuu" ei kerro kenellekään mitä rikkoutui.
	it('kertoo puuttuvasta MACista ja siitä mitä se rikkoo', () => {
		const { ISOMANKELI_MAC: _, ...ilman } = TAYSI;
		const r = aja(ilman);
		expect(r.stdout).toContain('ISOMANKELI_MAC PUUTTUU');
		expect(r.stdout).toMatch(/ei herää itsestään/);
	});

	// Kehityskoneella ei ole isomankelia. Tarkistus joka on siellä punainen opetetaan ohittamaan,
	// ja silloin se ei suojaa mitään.
	it('ei kaadu puuttuvasta arvosta ilman --vaadi', () => {
		const { ISOMANKELI_MAC: _, ...ilman } = TAYSI;
		expect(aja(ilman).status).toBe(0);
	});

	it('--vaadi kaataa käyttöönoton puuttuvasta arvosta', () => {
		const { ISOMANKELI_MAC: _, ...ilman } = TAYSI;
		const r = aja(ilman, '--vaadi');
		expect(r.status).toBe(1);
		expect(r.stderr).toContain('käyttöönotto keskeytetty');
	});

	// Väärä muoto on vaarallisempi kuin puuttuva: `lahetaWol()` yrittää lähettää ja kaatuu
	// vasta ajossa, kun taas puuttuva arvo on ainakin johdonmukaisesti pois päältä.
	it('löytää kelvottoman MAC-muodon', () => {
		const r = aja({ ...TAYSI, ISOMANKELI_MAC: '60-cf-84' }, '--vaadi');
		expect(r.status).toBe(1);
		expect(r.stdout).toContain('muoto ei kelpaa');
	});

	it('hyväksyy väliviivamuodon — se on kelvollinen MAC', () => {
		expect(aja({ ...TAYSI, ISOMANKELI_MAC: 'aa-bb-cc-dd-ee-ff' }, '--vaadi').status).toBe(0);
	});

	// Arvot ovat laitetunnisteita ja tuloste päätyy lokiin ja terminaalihistoriaan
	// (kalenteri-julkaisu). Tarkistus saa kertoa onko arvo asetettu, ei mikä se on.
	it('ei tulosta yhtäkään arvoa', () => {
		const r = aja(TAYSI);
		for (const arvo of Object.values(TAYSI)) expect(r.stdout).not.toContain(arvo);
	});

	/**
	 * Tämä on korjaus omaan vikaan. Ensimmäinen versio luki vain repon `.env`:iä, joten
	 * käyttöönottokontissa se auditoi kehitysympäristön ja raportoi kalenteriviennin
	 * puuttuvaksi vaikka `/etc/kalenteri/env`:issä se oli asetettu. Väärää tiedostoa lukeva
	 * tarkistus on väärässä yhtä lailla vihreänä kuin punaisena.
	 */
	it('lukee arvot env-tiedostosta ja kertoo minkä luki', () => {
		const kansio = mkdtempSync(join(tmpdir(), 'valmius-env-'));
		const polku = join(kansio, 'env');
		try {
			writeFileSync(
				polku,
				'# kommentti\n' +
					'ISOMANKELI_MAC=aa:bb:cc:dd:ee:ff\n' +
					'LLAMA_URL=http://127.0.0.1:8080/v1\n' +
					'GOOGLE_TARGET_CALENDAR_ID=kohde@group.calendar.google.com\n',
			);
			const r = spawnSync(process.execPath, [SKRIPTI, '--env', polku, '--vaadi'], {
				encoding: 'utf8',
				env: { PATH: process.env.PATH ?? '' },
			});
			expect(r.status).toBe(0);
			expect(r.stdout).toContain(`Arvot: ${polku}`);
		} finally {
			rmSync(kansio, { recursive: true, force: true });
		}
	});

	it('ympäristö voittaa env-tiedoston — systemd voi asettaa arvon suoraan', () => {
		const kansio = mkdtempSync(join(tmpdir(), 'valmius-env-'));
		const polku = join(kansio, 'env');
		try {
			// Tiedostossa kelvoton muoto, ympäristössä kelvollinen: jos tiedosto voittaisi,
			// tulos olisi punainen.
			writeFileSync(polku, 'ISOMANKELI_MAC=ei-mac\n');
			const r = spawnSync(process.execPath, [SKRIPTI, '--env', polku, '--vaadi'], {
				encoding: 'utf8',
				env: { PATH: process.env.PATH ?? '', ...TAYSI },
			});
			expect(r.status).toBe(0);
		} finally {
			rmSync(kansio, { recursive: true, force: true });
		}
	});

	it('kertoo kun env-tiedostoa ei löytynyt lainkaan', () => {
		const r = spawnSync(process.execPath, [SKRIPTI, '--env', '/ei/ole/olemassa'], {
			encoding: 'utf8',
			env: { PATH: process.env.PATH ?? '', ...TAYSI },
		});
		expect(r.status).toBe(0);
		expect(r.stdout).toContain('env-tiedostoa ei löytynyt');
	});

	it('valinnainen puuttuva arvo ei ole vika', () => {
		const { WOL_BROADCAST: _, ...ilman } = TAYSI;
		const r = aja(ilman, '--vaadi');
		expect(r.status).toBe(0);
		expect(r.stdout).toContain('valinnainen');
	});
});
