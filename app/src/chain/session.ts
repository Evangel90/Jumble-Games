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
/** This tab's session, so a refresh drops straight back in (sessionStorage: this tab only). */
const RESUME_KEY = 'jumble.session'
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
  /** The guest key was just restored from a recovery link. */
  recovered: boolean
  connect: () => Promise<void>
  useGuest: () => void
  /** Back to the key choice (MetaMask or guest). A guest key stays saved in this browser, so choosing guest again returns the same key. */
  signOut: () => void
  refresh: () => Promise<void>
  fund: (eth?: string) => Promise<void>
  sweep: (to?: Address) => Promise<bigint>
}

let account: PrivateKeyAccount | null = null
let burnerClient: WalletClient | null = null
let ownerClient: WalletClient | null = null

const ethereum = () => (window as unknown as { ethereum?: EIP1193Provider }).ethereum

export function burnerAccount() {
  if (!account) throw new Error('No game wallet yet')
  return account
}
export function burnerWallet() {
  if (!burnerClient) throw new Error('No game wallet yet')
  return burnerClient
}

function installKey(pk: Hex) {
  account = privateKeyToAccount(pk)
  burnerClient = createWalletClient({ account, chain: CHAIN, transport: http(RPC_URL) })
  return account.address
}

const isKey = (v: unknown): v is Hex => typeof v === 'string' && /^0x[0-9a-fA-F]{64}$/.test(v)

function remember(v: { kind: 'mm'; pk: Hex; owner: Address } | { kind: 'guest' }) {
  try {
    sessionStorage.setItem(RESUME_KEY, JSON.stringify(v))
  } catch {
    /* private mode */
  }
}

/** Guests: a link that restores this key in any browser. Anyone holding it controls the key. */
export function recoveryLink() {
  let pk: string | null = null
  try {
    pk = localStorage.getItem(GUEST_KEY)
  } catch {
    /* ignore */
  }
  return isKey(pk) ? `${window.location.origin}${window.location.pathname}#recover=${pk}` : null
}

/** `#recover=0x…` in the address bar: adopt that guest key (keeping any previous one aside). */
function importRecovery(): boolean {
  const m = window.location.hash.match(/^#recover=(0x[0-9a-fA-F]{64})$/)
  if (!m) return false
  // Take the key out of the address bar (and the history) straight away.
  window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
  try {
    const prev = localStorage.getItem(GUEST_KEY)
    if (prev && prev !== m[1]) localStorage.setItem(`${GUEST_KEY}.prev`, prev)
    localStorage.setItem(GUEST_KEY, m[1])
  } catch {
    /* private mode: still usable in this tab */
  }
  installKey(m[1] as Hex)
  remember({ kind: 'guest' })
  return true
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
  recovered: false,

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
      const pk = keccak256(sig)
      const burner = installKey(pk)
      remember({ kind: 'mm', pk, owner })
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
    remember({ kind: 'guest' })
    set({ burner, owner: null, guest: true, status: 'ready', error: null })
    void get().refresh()
  },

  signOut() {
    account = null
    burnerClient = null
    ownerClient = null
    try {
      sessionStorage.removeItem(RESUME_KEY)
    } catch {
      /* private mode */
    }
    set({ status: 'none', error: null, owner: null, burner: null, balance: 0n, guest: false, recovered: false })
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

  /**
   * Empty the game wallet: everything it holds, less the fee for this one transfer, goes to
   * `to` (your MetaMask address when you signed in with it). Returns what was sent, in wei.
   */
  async sweep(to) {
    const { owner, burner } = get()
    const dest = to ?? owner
    if (!dest || !burner || !burnerClient || !account) return 0n
    try {
      set({ error: null })
      const bal = await publicClient.getBalance({ address: burner })
      const fees = await publicClient.estimateFeesPerGas()
      const maxFee = (fees.maxFeePerGas ?? 0n) * 2n
      const cost = 21000n * maxFee
      if (bal <= cost) {
        set({ error: 'There is too little left in the game wallet to cover the fee for sending it.' })
        return 0n
      }
      const hash = await burnerClient.sendTransaction({
        account,
        chain: CHAIN,
        to: dest,
        value: bal - cost,
        gas: 21000n,
        maxFeePerGas: maxFee,
        maxPriorityFeePerGas: fees.maxPriorityFeePerGas,
      })
      await publicClient.waitForTransactionReceipt({ hash })
      await get().refresh()
      return bal - cost
    } catch (e) {
      set({ error: friendly(e) })
      return 0n
    }
  },
}))

export const ethText = (wei: bigint) => Number(formatEther(wei)).toFixed(4)

export function friendly(e: unknown): string {
  const err = e as { shortMessage?: string; message?: string; code?: number; name?: string }
  if (err?.code === 4001 || /rejected|denied/i.test(err?.message ?? '')) return 'You cancelled the request in your wallet.'
  if (/insufficient funds/i.test(err?.message ?? '')) return 'Your game wallet is out of Sepolia ETH. Top it up and try again.'
  return err?.shortMessage ?? err?.message ?? String(e)
}

/**
 * On load: a recovery link, or this tab's session from before a refresh. MetaMask sessions come
 * back without a new signature (the derived key is kept for this tab only); funding still goes
 * through MetaMask, which already knows this site.
 */
function resume() {
  if (importRecovery()) {
    useSession.setState({ burner: account!.address, owner: null, guest: true, status: 'ready', recovered: true })
    void useSession.getState().refresh()
    return
  }
  let saved: { kind?: string; pk?: unknown; owner?: unknown } | null = null
  try {
    saved = JSON.parse(sessionStorage.getItem(RESUME_KEY) ?? 'null')
  } catch {
    saved = null
  }
  if (saved?.kind === 'guest') {
    let pk: string | null = null
    try {
      pk = localStorage.getItem(GUEST_KEY)
    } catch {
      /* ignore */
    }
    if (isKey(pk)) useSession.getState().useGuest()
  } else if (saved?.kind === 'mm' && isKey(saved.pk) && typeof saved.owner === 'string') {
    const owner = saved.owner as Address
    const burner = installKey(saved.pk)
    const provider = ethereum()
    if (provider) ownerClient = createWalletClient({ account: owner, chain: CHAIN, transport: custom(provider) })
    useSession.setState({ owner, burner, guest: false, status: 'ready' })
    void useSession.getState().refresh()
  }
}
resume()
