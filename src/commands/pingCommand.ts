import { Command, textResult, type OptionGetter, type CommandResult } from '../lib/command.ts';
import { ping as waifuPing } from '../waifu.ts';
import { ping as mrPing } from '../modrinth.ts';
import { ping as cfPing } from '../curseforge.ts';
import { ping as discordPing } from '../lib/command.ts';

export class PingCommand extends Command<never> {
	constructor(name: string, description: string) {
		super(name, description);
	}

	async executeImpl(_e: Env, _go: OptionGetter<never>, id: string): Promise<CommandResult> {
		const [waifu, modrinth, curseforge, discord] = await Promise.all([waifuPing(), mrPing(), cfPing(), discordPing()]);

		return Promise.resolve(textResult(`
WAIFU: ${waifu}ms
Modrinth: ${modrinth}ms
CurseForge: ${curseforge}ms
Discord: ${discord}ms
		`));
	}
}
