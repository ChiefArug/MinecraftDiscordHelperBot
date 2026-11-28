import { type CommandInteraction, type CommandOption, type CommandOptions, CommandOptionType, type CommandOptionTypeT, InteractionContextType } from './discord.ts';

import { AckResponse, ComponentResponse, MessageResponse } from './response.ts';
import { Component, TextComponent } from './component.ts';
import { commandResultKey, saveToCache } from './cache.ts';
import { countPages, getPage, makePaginationButtons } from './pagination.ts';
import { ModInfoComponent } from './extraComponents.ts';
import type { FinishedModInfo } from './modInfo.ts';
import { error, errorResponse, extractStack } from './error.ts';
import { sleep } from './util.ts';

export type OptionKey<O extends CommandOptions> = keyof O & string;

type __defaultedOptionGetter<O extends CommandOptions> = <K extends OptionKey<O>, D extends CommandOptionTypeT[O[K]] | undefined>(
	option: K,
	defaultValue: D,
) => CommandOptionTypeT[O[K]] | D;
type __nullableOptionGetter<O extends CommandOptions> = <K extends OptionKey<O>>(option: K) => CommandOptionTypeT[O[K]] | undefined;

export type OptionGetter<O extends CommandOptions> = __defaultedOptionGetter<O> & __nullableOptionGetter<O>;

export type StringArg<K extends string> = { [k in K]: typeof CommandOptionType.STRING };
export type BoolArg<K extends string> = { [k in K]: typeof CommandOptionType.BOOLEAN };
export type SelectionArg<K extends readonly string[]> = { [k in keyof K]: typeof CommandOptionType.STRING };
export type CommandSuccessResult = { modInfos: FinishedModInfo[]; index: Record<string, number>, metadata: {} };
export type CommandFailResult = { error: string };
export type CommandComponentResult = { components: Component[] };
export type CommandResult = CommandSuccessResult | CommandFailResult | CommandComponentResult;
/**
 * A class representing a Discord command.
 * @typeParam O Map of string keys to command types that this command accepts. Makes {@link getOption} and the command constructor completely typesafe.
 * @example
 * class ExampleCommand extends Command<StringArg<'name'> & BoolArg<'refresh'>> { ... }
 */
export abstract class Command<O extends CommandOptions> {
	readonly name: string;
	readonly description: string;
	readonly contexts: InteractionContextType[];
	//TODO: replace CommandOption type with a class that maps name -> property and overrides toJSON() to provide the list form for discord
	readonly options: CommandOption<O>[];

	protected static readonly ALL_INTERACTIONS = [
		InteractionContextType.GUILD,
		InteractionContextType.BOT_DM,
		InteractionContextType.PRIVATE_CHANNEL,
	];

	/**
	 * @param name Command name.
	 * @param description Description of the command. If type is `never` then you must specify some options using another constructor.
	 * @protected
	 */
	protected constructor(name: string, description: [O] extends [never] ? string : never);
	/**
	 * @param name Command name.
	 * @param description Description of the command.
	 * @param options Options of the command. These must also be specified in the command's generics.
	 * @param contexts Optional list of {@link InteractionContextType InterationContextTypes} to use.
	 * @protected
	 */
	protected constructor(
		name: string,
		description: string,
		options: { [K in keyof O & string]: CommandOption<O, K> },
		contexts?: InteractionContextType[],
	);
	/**
	 * @param name Command name.
	 * @param description Description of the command.
	 * @param options Options of the command. These must also be specified in the command's generics.
	 * @param contexts List of contexts that the command can be used in.
	 * @param iAmASuperClassThatIsDynamicallyPassingOptions <code>true</code> if this is a superclass that accepts parameters dynamically. Note this cannot be <code>false</code>. Please don't use this constructor unless you are a superclass that needs to dynamically pass options.
	 * @protected
	 */
	protected constructor(
		name: string,
		description: string,
		options: { [K in keyof O & string]: CommandOption<O, K> } | undefined,
		contexts: InteractionContextType[] | undefined,
		iAmASuperClassThatIsDynamicallyPassingOptions: true,
	);
	protected constructor(
		name: string,
		description: string,
		options?: { [K in keyof O & string]: CommandOption<O, K> },
		contexts: InteractionContextType[] = Command.ALL_INTERACTIONS,
		iAmASuperClassThatIsDynamicallyPassingOptions: boolean = false,
	) {
		this.name = name;
		this.description = description;
		this.options = Object.values(options ?? {});
		this.contexts = contexts;
		// noinspection BadExpressionStatementJS
		iAmASuperClassThatIsDynamicallyPassingOptions;
	}

	/**
	 * Handle this command being executed.
	 * @param env Environment Variables
	 * @param getOption Helper function to get an option
	 * @param id The unique id of this command invocation
	 * @returns An object containing both the resulting components and the index of results, based on their order in {@link results}.
	 * If the index returned is undefined then this response will not be cached.
	 * @protected
	 */
	// TODO: refactor so this takes a single object that can be split out for the different params (so i can add stuff to it without breaking thigns)
	//  object needs to have a way to submit stuff to be awaited after we return a response.
	protected abstract executeImpl(env: Env, getOption: OptionGetter<O>, id: string): Promise<CommandResult>;

	/**
	 * Execute this command from the provided interaction information and environment variables
	 * @param int The interaction parsed from Discord
	 * @param env Environment variables
	 * @param ctx Context of the request
	 * @return The interaction response to respond with immediately, or undefined if the response was sent elsewhere
	 */
	async execute(int: CommandInteraction<O>, env: Env, ctx: ExecutionContext<any>): Promise<void> {
		const optionGetter: OptionGetter<O> = getOptionGetter(this.options, int);

		let finisher = new AbortController();

		const base = `https://discord.com/api/v10/webhooks/${env.DISCORD_APPLICATION_ID}/${int.token}`;

		const callback = new URL(`https://discord.com/api/v10/interactions/${int.id}/${int.token}/callback`);
		await fetch(new AckResponse().request(callback));
		// this block executes the command, then tries to gracefully deal with any errors.
		// it is not awaited, instead it is passed to CF to finish after the response is returned, and will time out after 30s.
		ctx.waitUntil(
			this.executeImpl(env, optionGetter, int.id)
				// first stage, basic response. both success and errors edit the original message
				.then(
					(result) => this.buildResponse(result, ctx, int, base),
					(err) =>
						new MessageResponse(errorResponse(int.id, extractStack(err), int)).request(new URL(base + '/messages/@original'), 'PATCH')
				)
				.then(fetch)
				// second stage, more error handling. will send a new message rather than try edit the original response
				.then((res) => {
					if (res.status !== 200) {
						return res.text().then((txt) => {
							const message = errorResponse(int.id, txt, int);
							return fetch(new MessageResponse(message).request(new URL(base), 'POST'));
						});
					}
				})
				.catch((err) => {
					error(int.id, extractStack(err), int);
				})
				.then(() => {
					finisher.abort();
				}),
		);


		// Delay by a while so we get more execution time
		await sleep(120_000, finisher.signal).catch(_ => {});
		// TODO: add snarky edits
	}

	private buildResponse(result: CommandResult, ctx: ExecutionContext<any>, int: CommandInteraction<any>, base: string) {
		const componentResult: Component[] = [];

		if ('error' in result) componentResult.push(new TextComponent(result.error));
		else if ('components' in result) componentResult.push(...result.components);
		else {
			const { index, modInfos, metadata } = result;
			const components = modInfos.map((mi, i) => new ModInfoComponent(mi, i));
			componentResult.push(...getPage(components, 1));
			const maxPage = countPages(components);

			if (index !== undefined) ctx.waitUntil(saveToCache({ index, modInfos, metadata }, commandResultKey(int.id)));

			if (componentResult.length != components.length) {
				// add pagination if needed
				componentResult.push(makePaginationButtons(this.name, int.id, 1, maxPage, 0));
			}
		}

		return new ComponentResponse(componentResult).request(new URL(base + '/messages/@original'), 'PATCH');
	}
}

type OptionType<O extends CommandOptions, K extends OptionKey<O>> = CommandOptionTypeT[O[K]];

function getOptionGetter<O extends CommandOptions>(options: CommandOption<O>[], int: CommandInteraction<O>): OptionGetter<O> {
	function getOption<K extends OptionKey<O>, D extends OptionType<O, K> | undefined>(name: K, def?: D): OptionType<O, K> | D;
	function getOption<K extends OptionKey<O>, D extends OptionType<O, K> | undefined>(name: K, def?: D): OptionType<O, K> | D | undefined {
		const optionData = int.data.options.find((o) => o.name === name);

		if (optionData) return optionData.value;
		const option = options.find((o) => o.name === name);

		// programmer error, should never happen tho due to the typing system
		if (!option) throw new Error(`Option ${name} does not exist in command ${name}!`);

		return def;
	}

	return getOption;
}

export function textResult(error: string): CommandResult {
	return { error };
}

export const ping = async (): Promise<number> => {
	const start = performance.now();
	await fetch('https://discord.com/api?cachebuster=' + start);
	const end = performance.now();
	return end - start;
}
