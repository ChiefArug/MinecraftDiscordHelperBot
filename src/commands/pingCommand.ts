import { Command, textResult, type OptionGetter, type CommandResult } from '../lib/command.ts';
import { query } from '../waifu.ts';

export class PingCommand extends Command<never> {
	constructor(name: string, description: string) {
		super(name, description);
	}

	executeImpl(_e: Env, _go: OptionGetter<never>, id: string): Promise<CommandResult> {
		// const waifuPing = query() //TODO: add ping to waifu, modrinth and cf here
		return Promise.resolve(textResult('Pong!'));
	}
}
