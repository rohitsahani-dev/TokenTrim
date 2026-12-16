
import { useState } from 'react'
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Bell,
  ChevronDown,
  CircleHelp,
  Cpu,
  Gauge,
  LayoutDashboard,
  Plus,
  Settings,
  ShieldCheck,
  Sparkles,
  Wallet,
  Zap,
  X,
} from 'lucide-react'
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

const chartData = [
  { month: 'Jul', current: 820, optimized: 620 },
  { month: 'Aug', current: 940, optimized: 690 },
  { month: 'Sep', current: 880, optimized: 650 },
  { month: 'Oct', current: 1100, optimized: 780 },
  { month: 'Nov', current: 1020, optimized: 720 },
  { month: 'Dec', current: 1240, optimized: 810 },
]

const initialWorkloads = [
  {
    name: 'Customer support chatbot',
    provider: 'OpenAI',
    model: 'GPT-4.1',
    requests: '120,000',
    cost: '$840.00',
    color: '#9b8cff',
  },
  {
    name: 'Document summarization',
    provider: 'Anthropic',
    model: 'Claude Sonnet',
    requests: '45,000',
    cost: '$285.00',
    color: '#e5a46b',
  },
  {
    name: 'Product classification',
    provider: 'Google',
    model: 'Gemini Flash',
    requests: '80,000',
    cost: '$96.00',
    color: '#65c9a6',
  },
]

const navigation = [
  { label: 'Overview', icon: LayoutDashboard },
  { label: 'Workloads', icon: Activity },
  { label: 'Optimization', icon: Gauge },
]

function App() {
  const [activePage, setActivePage] = useState('Overview')
  const [showAddModal, setShowAddModal] = useState(false)
  const [workloads, setWorkloads] = useState(initialWorkloads)
  const [newWorkload, setNewWorkload] = useState('')

  const addWorkload = () => {
    if (!newWorkload.trim()) return

    setWorkloads([
      ...workloads,
      {
        name: newWorkload.trim(),
        provider: 'Not configured',
        model: 'Select a model',
        requests: '—',
        cost: '—',
        color: '#9b8cff',
      },
    ])
    setNewWorkload('')
    setShowAddModal(false)
    setActivePage('Workloads')
  }

  return (
    <div className="min-h-screen bg-[#090a0f] text-white">
      <div className="flex min-h-screen">
        {/* Sidebar */}
        <aside className="hidden w-[250px] shrink-0 flex-col border-r border-white/[0.07] bg-[#0c0d13] px-5 py-6 lg:flex">
          <div className="mb-12 flex items-center gap-3 px-2">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-500 shadow-lg shadow-violet-500/20">
              <Zap size={22} className="text-white" fill="white" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight">TokenTrim</h1>
              <p className="text-[10px] uppercase tracking-[2px] text-gray-500">
                AI cost optimizer
              </p>
            </div>
          </div>

          <p className="mb-4 px-3 text-[10px] font-semibold uppercase tracking-[2px] text-gray-600">
            Workspace
          </p>

          <nav className="space-y-1">
            {navigation.map(({ label, icon: Icon }) => (
              <button
                key={label}
                onClick={() => setActivePage(label)}
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-sm transition ${
                  activePage === label
                    ? 'bg-violet-500/10 font-medium text-violet-300'
                    : 'text-gray-500 hover:bg-white/[0.04] hover:text-white'
                }`}
              >
                <Icon size={18} />
                {label}
                {label === 'Optimization' && (
                  <span className="ml-auto rounded-md bg-violet-500/15 px-2 py-0.5 text-[9px] text-violet-300">
                    NEW
                  </span>
                )}
              </button>
            ))}
          </nav>

          <div className="mt-10">
            <p className="mb-4 px-3 text-[10px] font-semibold uppercase tracking-[2px] text-gray-600">
              Preferences
            </p>
            <button
              onClick={() => setActivePage('Settings')}
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-sm transition ${
                activePage === 'Settings'
                  ? 'bg-violet-500/10 text-violet-300'
                  : 'text-gray-500 hover:bg-white/[0.04] hover:text-white'
              }`}
            >
              <Settings size={18} />
              Settings
            </button>
            <button
              onClick={() => setActivePage('Help')}
              className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-sm text-gray-500 transition hover:bg-white/[0.04] hover:text-white"
            >
              <CircleHelp size={18} />
              Help center
            </button>
          </div>

          <div className="mt-auto rounded-2xl border border-violet-500/20 bg-gradient-to-br from-violet-500/10 to-transparent p-4">
            <div className="mb-3 flex items-center gap-2 text-violet-300">
              <Sparkles size={16} />
              <span className="text-xs font-semibold">Powered by Meterline</span>
            </div>
            <p className="text-xs leading-5 text-gray-400">
              Make smarter model decisions. Spend less on AI.
            </p>
            <p className="mt-3 text-[10px] text-gray-600">Free optimization toolkit</p>
          </div>
        </aside>

        {/* Main content */}
        <main className="min-w-0 flex-1">
          {/* Header */}
          <header className="flex h-[76px] items-center justify-between border-b border-white/[0.07] px-5 sm:px-8">
            <div>
              <p className="text-xs text-gray-500">Workspace / {activePage}</p>
              <h2 className="mt-1 text-lg font-semibold">{activePage}</h2>
            </div>

            <div className="flex items-center gap-3">
              <span className="hidden rounded-full border border-emerald-500/20 bg-emerald-500/[0.07] px-3 py-1.5 text-[11px] text-emerald-400 sm:block">
                <span className="mr-2 inline-block h-1.5 w-1.5 rounded-full bg-emerald-400" />
                System operational
              </span>
              <button
                aria-label="Notifications"
                className="rounded-xl border border-white/[0.08] p-2.5 text-gray-400 hover:bg-white/[0.05]"
              >
                <Bell size={17} />
              </button>
              <button className="flex items-center gap-2 rounded-xl border border-white/[0.08] p-2 text-sm">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-violet-500/20 text-xs font-bold text-violet-300">
                  T
                </span>
                <span className="hidden text-gray-300 sm:block">Team workspace</span>
                <ChevronDown size={14} className="text-gray-500" />
              </button>
            </div>
          </header>

          <div className="mx-auto max-w-[1450px] space-y-7 p-5 sm:p-8">
            {/* Page introduction */}
            <section className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
              <div>
                <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-violet-500/20 bg-violet-500/[0.07] px-3 py-1.5 text-[10px] font-medium text-violet-300">
                  <Sparkles size={12} />
                  INTELLIGENT MODEL COST ANALYSIS
                </div>
                <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                  Your AI spending, <span className="text-gray-500">under control.</span>
                </h1>
                <p className="mt-2 max-w-xl text-sm leading-6 text-gray-500">
                  Understand your LLM usage, discover cheaper alternatives, and
                  optimize your AI infrastructure.
                </p>
              </div>

              <button
                onClick={() => setShowAddModal(true)}
                className="flex items-center justify-center gap-2 rounded-xl bg-violet-500 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-violet-500/20 transition hover:bg-violet-400"
              >
                <Plus size={17} />
                Add workload
              </button>
            </section>

            {/* Demo notice */}
            <div className="flex items-start gap-3 rounded-xl border border-amber-500/15 bg-amber-500/[0.04] px-4 py-3">
              <ShieldCheck size={17} className="mt-0.5 shrink-0 text-amber-400" />
              <p className="text-xs leading-5 text-gray-400">
                <span className="font-semibold text-amber-300">Preview data:</span>{' '}
                These figures are illustrative UI data, not live provider prices
                or calculated savings. The verified pricing and optimization
                engine will replace them.
              </p>
            </div>

            {/* Metric cards */}
            <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <MetricCard
                title="Current monthly spend"
                value="$1,221.00"
                detail="Illustrative workload data"
                icon={Wallet}
                iconColor="text-violet-300"
                iconBg="bg-violet-500/10"
              />
              <MetricCard
                title="Potential monthly savings"
                value="—"
                detail="Awaiting cost analysis"
                icon={ArrowDownRight}
                iconColor="text-emerald-400"
                iconBg="bg-emerald-500/10"
              />
              <MetricCard
                title="Active workloads"
                value={String(workloads.length).padStart(2, '0')}
                detail="Configured workload entries"
                icon={Cpu}
                iconColor="text-blue-400"
                iconBg="bg-blue-500/10"
              />
              <MetricCard
                title="Optimization score"
                value="—"
                detail="Not calculated yet"
                icon={Gauge}
                iconColor="text-amber-400"
                iconBg="bg-amber-500/10"
              />
            </section>

            {/* Chart and analysis */}
            <section className="grid gap-5 xl:grid-cols-[1.7fr_1fr]">
              <div className="rounded-2xl border border-white/[0.07] bg-[#101119] p-5 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="font-semibold">Spending overview</h3>
                    <p className="mt-1 text-xs text-gray-500">
                      Illustrative six-month cost comparison
                    </p>
                  </div>
                  <span className="rounded-lg border border-white/[0.08] px-3 py-2 text-xs text-gray-400">
                    Last 6 months
                  </span>
                </div>

                <div className="mt-6 h-[260px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={chartData}>
                      <defs>
                        <linearGradient id="currentFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#9b8cff" stopOpacity={0.25} />
                          <stop offset="100%" stopColor="#9b8cff" stopOpacity={0} />
                        </linearGradient>
                        <linearGradient id="optimizedFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#50c99b" stopOpacity={0.2} />
                          <stop offset="100%" stopColor="#50c99b" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke="#ffffff0b" vertical={false} />
                      <XAxis
                        dataKey="month"
                        stroke="#555"
                        tickLine={false}
                        axisLine={false}
                        tick={{ fill: '#777', fontSize: 11 }}
                      />
                      <YAxis
                        stroke="#555"
                        tickLine={false}
                        axisLine={false}
                        tick={{ fill: '#777', fontSize: 11 }}
                        tickFormatter={(value) => `$${value}`}
                      />
                      <Tooltip
                        contentStyle={{
                          background: '#191a25',
                          border: '1px solid #ffffff18',
                          borderRadius: '12px',
                          color: '#fff',
                          fontSize: '12px',
                        }}
                        formatter={(value) => [`$${value}`, '']}
                      />
                      <Area
                        type="monotone"
                        dataKey="current"
                        name="Current"
                        stroke="#9b8cff"
                        strokeWidth={2}
                        fill="url(#currentFill)"
                      />
                      <Area
                        type="monotone"
                        dataKey="optimized"
                        name="Illustrative optimized"
                        stroke="#50c99b"
                        strokeWidth={2}
                        fill="url(#optimizedFill)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>

                <div className="mt-4 flex flex-wrap gap-5 text-xs text-gray-400">
                  <span className="flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full bg-violet-400" />
                    Current cost
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full bg-emerald-400" />
                    Illustrative optimized cost
                  </span>
                </div>
              </div>

              {/* Optimization panel */}
              <div className="flex flex-col rounded-2xl border border-white/[0.07] bg-[#101119] p-5 sm:p-6">
                <div className="flex items-center gap-2">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-500/10 text-violet-300">
                    <Sparkles size={18} />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold">Optimization insights</h3>
                    <p className="text-[11px] text-gray-500">Your next steps</p>
                  </div>
                </div>

                <div className="mt-6 flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-white/10 px-5 py-8 text-center">
                  <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-violet-500/10 text-violet-300">
                    <Gauge size={25} />
                  </div>
                  <h4 className="text-sm font-semibold">Ready to find savings?</h4>
                  <p className="mt-2 max-w-[230px] text-xs leading-5 text-gray-500">
                    Add your AI workloads and run the cost engine to discover
                    practical optimization opportunities.
                  </p>
                  <button
                    onClick={() => setActivePage('Workloads')}
                    className="mt-5 rounded-xl border border-violet-500/30 bg-violet-500/10 px-4 py-2.5 text-xs font-medium text-violet-300 transition hover:bg-violet-500/20"
                  >
                    View workloads
                  </button>
                </div>
                <p className="mt-4 text-center text-[10px] text-gray-600">
                  Recommendations will be based on verified pricing and quality tiers.
                </p>
              </div>
            </section>

            {/* Workloads table */}
            <section className="overflow-hidden rounded-2xl border border-white/[0.07] bg-[#101119]">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] px-5 py-5 sm:px-6">
                <div>
                  <h3 className="font-semibold">Your workloads</h3>
                  <p className="mt-1 text-xs text-gray-500">
                    AI applications and their current model configuration
                  </p>
                </div>
                <button
                  onClick={() => setShowAddModal(true)}
                  className="flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-xs text-gray-300 transition hover:bg-white/[0.05]"
                >
                  <Plus size={14} />
                  Add new
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full min-w-[700px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-white/[0.06] text-[10px] uppercase tracking-wider text-gray-600">
                      <th className="px-6 py-4 font-medium">Workload</th>
                      <th className="px-4 py-4 font-medium">Provider</th>
                      <th className="px-4 py-4 font-medium">Model</th>
                      <th className="px-4 py-4 font-medium">Monthly requests</th>
                      <th className="px-6 py-4 text-right font-medium">Monthly cost</th>
                    </tr>
                  </thead>
                  <tbody>
                    {workloads.map((workload, index) => (
                      <tr
                        key={`${workload.name}-${index}`}
                        className="border-b border-white/[0.04] last:border-0 hover:bg-white/[0.02]"
                      >
                        <td className="px-6 py-5">
                          <div className="flex items-center gap-3">
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{ backgroundColor: workload.color }}
                            />
                            <span className="font-medium text-gray-200">
                              {workload.name}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-5 text-gray-400">{workload.provider}</td>
                        <td className="px-4 py-5 text-gray-400">{workload.model}</td>
                        <td className="px-4 py-5 text-gray-400">{workload.requests}</td>
                        <td className="px-6 py-5 text-right font-medium text-gray-200">
                          {workload.cost}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="border-t border-white/[0.06] px-6 py-4 text-[11px] text-gray-600">
                {workloads.length} workload entries · Sample data until configured
              </div>
            </section>

            {/* Footer */}
            <footer className="flex flex-col justify-between gap-2 border-t border-white/[0.06] pt-5 text-[11px] text-gray-600 sm:flex-row">
              <p>TokenTrim · A free LLM cost optimization tool by Meterline.</p>
              <p>Built for smarter AI infrastructure decisions.</p>
            </footer>
          </div>
        </main>
      </div>

      {/* Add workload modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#14151f] p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold">Add a workload</h3>
              <button
                onClick={() => setShowAddModal(false)}
                aria-label="Close"
                className="rounded-lg p-2 text-gray-400 hover:bg-white/5 hover:text-white"
              >
                <X size={18} />
              </button>
            </div>
            <p className="mt-2 text-sm text-gray-500">
              Give your AI workload a name. You'll configure its model and usage next.
            </p>
            <input
              autoFocus
              value={newWorkload}
              onChange={(event) => setNewWorkload(event.target.value)}
              onKeyDown={(event) => event.key === 'Enter' && addWorkload()}
              placeholder="e.g. AI customer support"
              className="mt-5 w-full rounded-xl border border-white/10 bg-[#0b0c12] px-4 py-3 text-sm text-white outline-none placeholder:text-gray-600 focus:border-violet-500"
            />
            <div className="mt-5 flex justify-end gap-3">
              <button
                onClick={() => setShowAddModal(false)}
                className="rounded-xl border border-white/10 px-4 py-2.5 text-sm text-gray-400 hover:bg-white/5"
              >
                Cancel
              </button>
              <button
                onClick={addWorkload}
                disabled={!newWorkload.trim()}
                className="rounded-xl bg-violet-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-violet-400 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Add workload
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function MetricCard({
  title,
  value,
  detail,
  icon: Icon,
  iconColor,
  iconBg,
}: {
  title: string
  value: string
  detail: string
  icon: typeof Wallet
  iconColor: string
  iconBg: string
}) {
  return (
    <div className="rounded-2xl border border-white/[0.07] bg-[#101119] p-5 transition hover:border-white/[0.13]">
      <div className="flex items-center justify-between">
        <p className="text-xs text-gray-500">{title}</p>
        <div className={`flex h-9 w-9 items-center justify-center rounded-xl ${iconBg} ${iconColor}`}>
          <Icon size={18} />
        </div>
      </div>
      <p className="mt-5 text-2xl font-semibold tracking-tight">{value}</p>
      <p className="mt-2 text-[11px] text-gray-600">{detail}</p>
    </div>
  )
}

export default App
