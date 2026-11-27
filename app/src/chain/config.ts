import { createPublicClient, http, type Address } from 'viem'
import { sepolia } from 'viem/chains'
import deployments from './deployments.json'

/** Sepolia RPC. Set VITE_SEPOLIA_RPC to an Alchemy/Infura URL for production (the public node rate-limits). */
export const RPC_URL: string = import.meta.env.VITE_SEPOLIA_RPC || 'https://ethereum-sepolia-rpc.publicnode.com'
export const CHAIN = sepolia

interface Deployments {
  chainId: number
  contracts: Record<'Tournament' | 'TrapdoorFloor' | 'HiddenPath' | 'MarblesDuel', { address: string; block?: number }>
}

const d = deployments as unknown as Deployments
export const ADDR = {
  tournament: d.contracts.Tournament.address as Address,
  floor: d.contracts.TrapdoorFloor.address as Address,
  path: d.contracts.HiddenPath.address as Address,
  duel: d.contracts.MarblesDuel.address as Address,
}
/** Earliest block worth scanning for room events. */
export const DEPLOY_BLOCK = BigInt(Math.min(...Object.values(d.contracts).map((c) => c.block ?? 0)))

export const publicClient = createPublicClient({ chain: sepolia, transport: http(RPC_URL, { batch: true, retryCount: 4 }) })

/** Seconds since epoch, chain-ish clock (deadlines are block timestamps). */
export const chainNow = () => Date.now() / 1000
