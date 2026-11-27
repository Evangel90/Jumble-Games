import { create } from 'zustand'
import {
  createWalletClient,
  custom,
  formatEther,
  http,
  keccak256,
  parseEther,
  type Address,
  type EIP1193Provider,
  type Hex,
  type WalletClient,
} from 'viem'
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from 'viem/accounts'
import { CHAIN, RPC_URL, publicClient } from './config'

/**
 * The session key (D10, D20). MetaMask never signs game moves: it signs one fixed message, and
 * the hash of that signature becomes a burner key that owns your seat. The same wallet always
 * recovers the same key, on any device. Guests without MetaMask get a random local key.
 * MetaMask then funds the burner once; every move after that is silent.
 */
const MESSAGE = [
  'Jumble Games',
  '',
  'Sign to create your game session key on Sepolia.',
  'This is not a transaction and cannot move your funds.',
  '',
  'Version: 1',
].join('\n')

const GUEST_KEY = 'jumble.guestKey'
/** Enough for a whole tournament at current Sepolia fees, with a wide margin. */
export const FUND_ETH = '0.005'
/** Below this the burner asks to be topped up. */
export const LOW_ETH = parseEther('0.0008')

type Status = 'none' | 'connecting' | 'ready' | 'error'

interface SessionState {
  status: Status
  error: string | null
  /** MetaMask account (null for guests). */
  owner: Address | null
  /** The burner that owns the seat. */
  burner: Address | null
  balance: bigint
  guest: boolean
  connect: () => Promise<void>
  useGuest: () => void
  refresh: () => Promise<void>
  fund: (eth?: string) => Promise<void>
  sweep: () => Promise<void>
}

let account: PrivateKeyAccount | null = null
let burnerClient: WalletClient | null = null
let ownerClient: WalletClient | null = null

const ethereum = () => (window as unknown as { ethereum?: EIP1193Provider }).ethereum

export function burnerAccount() {
  if (!account) throw new Error('No session key yet')
  return account
}
export function burnerWallet() {
  if (!burnerClient) throw new Error('No session key yet')
  return burnerClient
}

function installKey(pk: Hex) {
  account = privateKeyToAccount(pk)
  burnerClient = createWalletClient({ account, chain: CHAIN, transport: http(RPC_URL) })
  return account.address
}

async function ensureSepolia(provider: EIP1193Provider) {
  const id = await provider.request({ method: 'eth_chainId' })
  if (Number(id) === CHAIN.id) return
  try {
    await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: `0x${CHAIN.id.toString(16)}` }] })
  } catch {
    await provider.request({
      method: 'wallet_addEthereumChain',
      params: [
        {
          chainId: `0x${CHAIN.id.toString(16)}`,
          chainName: 'Sepolia',
          nativeCurrency: { name: 'Sepolia ETH', symbol: 'ETH', decimals: 18 },
          rpcUrls: [RPC_URL],
          blockExplorerUrls: ['https://sepolia.etherscan.io'],
        },
      ],
    })
  }
}

export const useSession = create<SessionState>((set, get) => ({
  status: 'none',
  error: null,
  owner: null,
  burner: null,
  balance: 0n,
  guest: false,

  async connect() {
    const provider = ethereum()
    if (!provider) {
      set({ status: 'error', error: 'No browser wallet found. Install MetaMask, or play as a guest.' })
      return
    }
    set({ status: 'connecting', error: null })
    try {
      const [owner] = (await provider.request({ method: 'eth_requestAccounts' })) as Address[]
      await ensureSepolia(provider)
      ownerClient = createWalletClient({ account: owner, chain: CHAIN, transport: custom(provider) })
      const sig = await ownerClient.signMessage({ account: owner, message: MESSAGE })
      const burner = installKey(keccak256(sig))
      set({ owner, burner, guest: false, status: 'ready' })
      await get().refresh()
    } catch (e) {
      set({ status: 'error', error: friendly(e) })
    }
  },

  useGuest() {
    let pk: Hex | null = null
    try {
      pk = localStorage.getItem(GUEST_KEY) as Hex | null
    } catch {
      /* private mode: a fresh key for this tab */
    }
    if (!pk) {
      pk = generatePrivateKey()
      try {
        localStorage.setItem(GUEST_KEY, pk)
      } catch {
        /* ignore */
      }
    }
    const burner = installKey(pk)
    set({ burner, owner: null, guest: true, status: 'ready', error: null })
    void get().refresh()
  },

  async refresh() {
    const b = get().burner
    if (!b) return
    try {
      set({ balance: await publicClient.getBalance({ address: b }) })
    } catch {
      /* keep the last value */
    }
  },

  async fund(eth = FUND_ETH) {
    const { owner, burner } = get()
    if (!ownerClient || !owner || !burner) return
    try {
      set({ error: null })
      const hash = await ownerClient.sendTransaction({ account: owner, chain: CHAIN, to: burner, value: parseEther(eth) })
      await publicClient.waitForTransactionReceipt({ hash })
      await get().refresh()
    } catch (e) {
      set({ error: friendly(e) })
    }
  },

  /** Send what's left on the burner back to MetaMask. */
  async sweep() {
    const { owner, burner } = get()
    if (!owner || !burner || !burnerClient || !account) return
    const bal = await publicClient.getBalance({ address: burner })
    const fees = await publicClient.estimateFeesPerGas()
    const cost = 21000n * (fees.maxFeePerGas ?? 0n) * 2n
    if (bal <= cost) return
    const hash = await burnerClient.sendTransaction({
      account,
      chain: CHAIN,
      to: owner,
      value: bal - cost,
      gas: 21000n,
      maxFeePerGas: (fees.maxFeePerGas ?? 0n) * 2n,
      maxPriorityFeePerGas: fees.maxPriorityFeePerGas,
    })
    await publicClient.waitForTransactionReceipt({ hash })
    await get().refresh()
  },
}))

export const ethText = (wei: bigint) => Number(formatEther(wei)).toFixed(4)

export function friendly(e: unknown): string {
  const err = e as { shortMessage?: string; message?: string; code?: number; name?: string }
  if (err?.code === 4001 || /rejected|denied/i.test(err?.message ?? '')) return 'You cancelled the request in your wallet.'
  if (/insufficient funds/i.test(err?.message ?? '')) return 'Your game key is out of Sepolia ETH. Top it up from MetaMask.'
  return err?.shortMessage ?? err?.message ?? String(e)
}
