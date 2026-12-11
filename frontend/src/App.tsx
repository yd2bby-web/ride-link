import { useEffect, useRef, useState } from 'react'
import { Room as LiveKitRoom, RoomEvent, Track } from 'livekit-client'
import { RadioTower, Heart, Users, ShieldCheck, Settings, Bluetooth, Wifi, Signal, Mic, ChevronRight, Menu, X, LockKeyhole, Radio, CircleHelp, CalendarDays, LogIn, Shield, Save, Plus, RefreshCw, Check, Upload, Image as ImageIcon, UserPlus, UsersRound, UserCog, Trash2 } from 'lucide-react'

type RoomId = 'private' | 'general' | 'officer'
type Room = { id: RoomId; title: string; subtitle: string; description: string; color: string; icon: typeof Heart; access: string }
type TouringTheme = { id: number; name: string; is_active: boolean; created_at?: string; updated_at?: string }
type ClubProfile = { club_name: string; logo_url: string | null; updated_at?: string }
type TouringGroup = { id: number; name: string; theme_id: number | null; is_active: boolean; created_at?: string }
type GroupMember = { id: number; group_id?: number; member_number: string | null; member_name: string; role: string; status: string }
type MemberGroup = { id: number; name: string; theme_id: number | null; role: string; status: string; member_number: string; member_name: string }
type PrivateInvitation = { id: number; group_id: number; member_number: string; member_name: string | null; invited_by_id: string; invited_by: string | null; accepted: number }

const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000'
const rooms: Room[] = [
  { id: 'private', title: 'Private Room', subtitle: 'PRIVATE TALK', description: 'Ngobrol pribadi dengan pasangan atau teman perjalanan.', color: 'blue', icon: Heart, access: 'Undangan dan persetujuan peserta' },
  { id: 'general', title: 'General Room', subtitle: 'GROUP COMMUNICATION', description: 'Komunikasi seluruh anggota dalam rombongan touring.', color: 'green', icon: Users, access: 'Anggota grup touring' },
  { id: 'officer', title: 'Officer Room', subtitle: 'OFFICER COMMUNICATION', description: 'Koordinasi khusus petugas dan pengurus perjalanan.', color: 'amber', icon: ShieldCheck, access: 'Road Captain, Sweeper, Marshal, Officer' },
]

async function readJson<T>(response: Response): Promise<T> {
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.detail || `Request gagal (${response.status})`)
  return data as T
}

export default function App() {
  const [activeRoom, setActiveRoom] = useState<RoomId>('general')
  const [showSettings, setShowSettings] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [notice, setNotice] = useState('')
  const [themes, setThemes] = useState<TouringTheme[]>([])
  const [activeTheme, setActiveTheme] = useState<TouringTheme | null>(null)
  const [themeDraft, setThemeDraft] = useState('')
  const [editingThemeId, setEditingThemeId] = useState<number | null>(null)
  const [adminKey, setAdminKey] = useState('')
  const [adminThemes, setAdminThemes] = useState<TouringTheme[]>([])
  const [adminLoading, setAdminLoading] = useState(false)
  const [adminLoaded, setAdminLoaded] = useState(false)
  const [savingTheme, setSavingTheme] = useState(false)
  const [screen, setScreen] = useState<'login' | 'app'>('login')
  const [memberName, setMemberName] = useState('')
  const [memberNumber, setMemberNumber] = useState('')
  const [sessionToken, setSessionToken] = useState('')
  const [loginMemberNumber, setLoginMemberNumber] = useState('')
  const [loginGroupId, setLoginGroupId] = useState('')
  const [publicGroups, setPublicGroups] = useState<TouringGroup[]>([])
  const [loginThemeId, setLoginThemeId] = useState('')
  const [club, setClub] = useState<ClubProfile>({ club_name: 'RIDE LINK CLUB', logo_url: null })
  const [clubNameDraft, setClubNameDraft] = useState('')
  const [logoFile, setLogoFile] = useState<File | null>(null)
  const [savingClub, setSavingClub] = useState(false)
  const [adminGroups, setAdminGroups] = useState<TouringGroup[]>([])
  const [adminGroupsLoaded, setAdminGroupsLoaded] = useState(false)
  const [groupDraft, setGroupDraft] = useState('')
  const [groupThemeDraft, setGroupThemeDraft] = useState('')
  const [selectedAdminGroupId, setSelectedAdminGroupId] = useState<number | null>(null)
  const [adminGroupMembers, setAdminGroupMembers] = useState<GroupMember[]>([])
  const [newMemberName, setNewMemberName] = useState('')
  const [newMemberRole, setNewMemberRole] = useState('member')
  const [savingGroup, setSavingGroup] = useState(false)
  const [memberGroups, setMemberGroups] = useState<MemberGroup[]>([])
  const [selectedMemberGroupId, setSelectedMemberGroupId] = useState<number | null>(null)
  const [memberGroupLoading, setMemberGroupLoading] = useState(false)
  const [roomSwitching, setRoomSwitching] = useState(false)
  const [privateInvitations, setPrivateInvitations] = useState<PrivateInvitation[]>([])
  const [privateInviteeName, setPrivateInviteeName] = useState('')
  const [privateBusy, setPrivateBusy] = useState(false)
  const [voiceRoom, setVoiceRoom] = useState<LiveKitRoom | null>(null)
  const [voiceConnected, setVoiceConnected] = useState(false)
  const [voiceBusy, setVoiceBusy] = useState(false)
  const [voiceSpeaking, setVoiceSpeaking] = useState(false)
  const remoteAudioElements = useRef<Map<string, HTMLMediaElement>>(new Map())
  const selected = rooms.find((room) => room.id === activeRoom)!
  const logoSrc = club.logo_url ? `${API_BASE}${club.logo_url}${club.logo_url.includes('?') ? '&' : '?'}v=${encodeURIComponent(club.updated_at || '1')}` : ''

  const memberAuthHeaders = (extra: Record<string, string> = {}) => ({ ...extra, ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}) })

  async function loadClub() {
    try {
      const response = await fetch(`${API_BASE}/api/club`)
      const data = await readJson<ClubProfile>(response)
      setClub(data)
      setClubNameDraft(data.club_name || '')
    } catch (error) { setNotice(`Tidak dapat mengambil profil klub: ${(error as Error).message}`) }
  }

  async function loadPublicThemes() {
    try {
      const [listResponse, activeResponse] = await Promise.all([fetch(`${API_BASE}/api/themes`), fetch(`${API_BASE}/api/themes/active`)])
      const listData = await readJson<{ themes: TouringTheme[] }>(listResponse)
      const activeData = await readJson<{ theme: TouringTheme }>(activeResponse)
      setThemes(listData.themes)
      setActiveTheme(activeData.theme)
      setLoginThemeId(String(activeData.theme.id))
    } catch (error) { setNotice(`Tidak dapat mengambil tema dari server: ${(error as Error).message}`) }
  }

  async function loadPublicGroups() {
    try {
      const response = await fetch(`${API_BASE}/api/groups`)
      const data = await readJson<{ groups: TouringGroup[] }>(response)
      setPublicGroups(data.groups)
      setLoginGroupId((current) => current && data.groups.some((group) => String(group.id) === current) ? current : String(data.groups[0]?.id ?? ''))
    } catch (error) { setNotice(`Tidak dapat mengambil daftar grup touring: ${(error as Error).message}`) }
  }

  useEffect(() => { void loadPublicThemes(); void loadPublicGroups(); void loadClub() }, [])

  async function loadAdminThemes(key = adminKey) {
    if (!key.trim()) { setNotice('Masukkan Admin Key terlebih dahulu.'); return }
    setAdminLoading(true)
    try {
      const response = await fetch(`${API_BASE}/api/admin/themes`, { headers: { 'X-Admin-Key': key } })
      const data = await readJson<{ themes: TouringTheme[] }>(response)
      setAdminThemes(data.themes)
      setAdminLoaded(true)
      const active = data.themes.find((item) => item.is_active)
      setEditingThemeId(active?.id ?? null)
      setThemeDraft(active?.name ?? '')
      await loadClub()
      setNotice('Data Admin dan profil klub berhasil dimuat dari server.')
    } catch (error) { setNotice(`Gagal membuka pengelolaan Admin: ${(error as Error).message}`) }
    finally { setAdminLoading(false) }
  }

  async function saveTheme() {
    const cleanTheme = themeDraft.trim()
    if (cleanTheme.length < 3) { setNotice('Nama tema minimal 3 karakter.'); return }
    if (!adminKey.trim()) { setNotice('Masukkan Admin Key terlebih dahulu.'); return }
    setSavingTheme(true)
    try {
      const isEditing = editingThemeId !== null
      const response = await fetch(isEditing ? `${API_BASE}/api/admin/themes/${editingThemeId}` : `${API_BASE}/api/admin/themes`, {
        method: isEditing ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json', 'X-Admin-Key': adminKey }, body: JSON.stringify({ name: cleanTheme }),
      })
      const data = await readJson<{ theme: TouringTheme }>(response)
      await loadAdminThemes(adminKey)
      setThemeDraft(data.theme.name)
      setNotice(isEditing ? 'Nama tema berhasil diperbarui di server.' : 'Tema baru berhasil dibuat di server. Aktifkan tema jika ingin dipakai anggota.')
    } catch (error) { setNotice(`Gagal menyimpan tema: ${(error as Error).message}`) }
    finally { setSavingTheme(false) }
  }

  async function activateTheme(themeId: number) {
    if (!adminKey.trim()) { setNotice('Masukkan Admin Key terlebih dahulu.'); return }
    setSavingTheme(true)
    try {
      const response = await fetch(`${API_BASE}/api/admin/themes/${themeId}/activate`, { method: 'POST', headers: { 'X-Admin-Key': adminKey } })
      const data = await readJson<{ theme: TouringTheme }>(response)
      await loadPublicThemes(); await loadAdminThemes(adminKey)
      setThemeDraft(data.theme.name); setEditingThemeId(data.theme.id)
      setNotice('Tema touring berhasil diaktifkan untuk anggota.')
    } catch (error) { setNotice(`Gagal mengaktifkan tema: ${(error as Error).message}`) }
    finally { setSavingTheme(false) }
  }

  async function saveClubName() {
    if (!adminKey.trim()) { setNotice('Masukkan Admin Key terlebih dahulu.'); return }
    if (clubNameDraft.trim().length < 2) { setNotice('Nama klub minimal 2 karakter.'); return }
    setSavingClub(true)
    try {
      const response = await fetch(`${API_BASE}/api/admin/club`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json', 'X-Admin-Key': adminKey },
        body: JSON.stringify({ club_name: clubNameDraft.trim() }),
      })
      const data = await readJson<ClubProfile>(response)
      setClub(data); setClubNameDraft(data.club_name)
      setNotice('Nama klub berhasil disimpan ke server.')
    } catch (error) { setNotice(`Gagal menyimpan nama klub: ${(error as Error).message}`) }
    finally { setSavingClub(false) }
  }

  async function uploadClubLogo() {
    if (!adminKey.trim()) { setNotice('Masukkan Admin Key terlebih dahulu.'); return }
    if (!logoFile) { setNotice('Pilih file logo terlebih dahulu.'); return }
    if (logoFile.size > 2 * 1024 * 1024) { setNotice('Ukuran logo maksimal 2 MB.'); return }
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(logoFile.type)) { setNotice('Format logo harus PNG, JPG, atau WebP.'); return }
    setSavingClub(true)
    try {
      const form = new FormData(); form.append('file', logoFile)
      const response = await fetch(`${API_BASE}/api/admin/club/logo`, { method: 'POST', headers: { 'X-Admin-Key': adminKey }, body: form })
      const data = await readJson<{ logo_url: string; message: string }>(response)
      await loadClub(); setLogoFile(null)
      setNotice(data.message || 'Logo klub berhasil diunggah.')
    } catch (error) { setNotice(`Gagal mengunggah logo: ${(error as Error).message}`) }
    finally { setSavingClub(false) }
  }


  async function loadAdminGroups(key = adminKey) {
    if (!key.trim()) { setNotice('Masukkan Admin Key terlebih dahulu.'); return }
    try {
      const response = await fetch(`${API_BASE}/api/admin/groups`, { headers: { 'X-Admin-Key': key } })
      const data = await readJson<{ groups: TouringGroup[] }>(response)
      setAdminGroups(data.groups)
      setAdminGroupsLoaded(true)

      // Pertahankan pilihan yang masih ada; jika belum dipilih, pilih grup aktif pertama.
      const currentSelectionExists =
        selectedAdminGroupId !== null &&
        data.groups.some((g) => g.id === selectedAdminGroupId)

      const groupToSelect = currentSelectionExists
        ? data.groups.find((g) => g.id === selectedAdminGroupId)
        : (data.groups.find((g) => g.is_active) ?? data.groups[0])

      if (groupToSelect) {
        await loadAdminGroupMembers(groupToSelect.id)
      } else {
        setSelectedAdminGroupId(null)
        setAdminGroupMembers([])
      }

      setNotice(
        groupToSelect
          ? `Daftar ${data.groups.length} grup dimuat. Grup "${groupToSelect.name}" dipilih.`
          : 'Belum ada grup touring yang terdaftar.'
      )
    } catch (error) { setNotice(`Gagal memuat grup: ${(error as Error).message}`) }
  }

  async function createGroup() {
    const name = groupDraft.trim()
    if (name.length < 2) { setNotice('Nama grup minimal 2 karakter.'); return }
    setSavingGroup(true)
    try {
      const response = await fetch(`${API_BASE}/api/admin/groups`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Admin-Key': adminKey },
        body: JSON.stringify({ name, theme_id: groupThemeDraft ? Number(groupThemeDraft) : null }),
      })
      const data = await readJson<{ group: TouringGroup }>(response)
      setGroupDraft('')
      await loadAdminGroups()
      setSelectedAdminGroupId(data.group.id)
      await loadAdminGroupMembers(data.group.id)
      setNotice(`Grup "${data.group.name}" berhasil dibuat.`)
    } catch (error) { setNotice(`Gagal membuat grup: ${(error as Error).message}`) }
    finally { setSavingGroup(false) }
  }

  async function loadAdminGroupMembers(groupId: number) {
    setSelectedAdminGroupId(groupId)
    try {
      const response = await fetch(`${API_BASE}/api/admin/groups/${groupId}/members`, { headers: { 'X-Admin-Key': adminKey } })
      const data = await readJson<{ members: GroupMember[] }>(response)
      setAdminGroupMembers(data.members)
    } catch (error) { setNotice(`Gagal memuat anggota grup: ${(error as Error).message}`) }
  }

  async function addGroupMember() {
    if (!selectedAdminGroupId) { setNotice('Pilih grup terlebih dahulu.'); return }
    if (newMemberName.trim().length < 1) { setNotice('Masukkan nama anggota.'); return }
    setSavingGroup(true)
    try {
      const response = await fetch(`${API_BASE}/api/admin/groups/${selectedAdminGroupId}/members`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Admin-Key': adminKey },
        body: JSON.stringify({ member_name: newMemberName.trim(), role: newMemberRole }),
      })
      const data = await readJson<{ member: GroupMember }>(response)
      setNewMemberName('')
      await loadAdminGroupMembers(selectedAdminGroupId)
      setNotice(`Anggota berhasil ditambahkan dengan ID ${data.member.member_number || "belum tersedia"}.`)
      
    } catch (error) { setNotice(`Gagal menambahkan anggota: ${(error as Error).message}`) }
    finally { setSavingGroup(false) }
  }

  async function changeGroupMember(member: GroupMember, role: string, status: string) {
    if (!selectedAdminGroupId) return
    setSavingGroup(true)
    try {
      const response = await fetch(`${API_BASE}/api/admin/groups/${selectedAdminGroupId}/members/${member.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'X-Admin-Key': adminKey },
        body: JSON.stringify({ role, status }),
      })
      await readJson<{ member: GroupMember }>(response)
      await loadAdminGroupMembers(selectedAdminGroupId)
      setNotice(`Data anggota ${member.member_name} berhasil diperbarui.`)
    } catch (error) { setNotice(`Gagal memperbarui anggota: ${(error as Error).message}`) }
    finally { setSavingGroup(false) }
  }

  async function deactivateGroup(groupId: number) {
    if (!window.confirm('Nonaktifkan grup touring ini? Data anggota tetap tersimpan.')) return
    setSavingGroup(true)
    try {
      const response = await fetch(`${API_BASE}/api/admin/groups/${groupId}/deactivate`, {
        method: 'POST', headers: { 'X-Admin-Key': adminKey },
      })
      await readJson<{ message: string }>(response)
      if (selectedAdminGroupId === groupId) {
        setSelectedAdminGroupId(null)
        setAdminGroupMembers([])
      }
      await loadAdminGroups()
      setNotice('Grup berhasil dinonaktifkan.')
    } catch (error) { setNotice(`Gagal menonaktifkan grup: ${(error as Error).message}`) }
    finally { setSavingGroup(false) }
  }

  async function loadMemberGroups(number: string, groupId: number, tokenOverride?: string) {
    setMemberGroupLoading(true)
    try {
      const response = await fetch(`${API_BASE}/api/member/groups`, { headers: tokenOverride ? { Authorization: `Bearer ${tokenOverride}` } : memberAuthHeaders() })
      const data = await readJson<{ groups: MemberGroup[] }>(response)
      setMemberGroups(data.groups)
      const firstGroupId = data.groups[0]?.id ?? null
      setSelectedMemberGroupId(firstGroupId)
      if (firstGroupId !== null) await refreshPrivateInvitations(firstGroupId, number, tokenOverride)
      else setPrivateInvitations([])
      if (data.groups.length === 0) setNotice('ID ini belum terdaftar aktif pada grup touring yang dipilih. Hubungi Admin.')
    } catch (error) { setNotice(`Gagal memuat grup anggota: ${(error as Error).message}`) }
    finally { setMemberGroupLoading(false) }
  }

  async function login() {
    const number = loginMemberNumber.trim().toUpperCase()
    if (!/^((OF)(0[1-9]|1[0-4])|(ME)(1[5-9]|[2-4][0-9]|50))$/.test(number)) { setNotice('Format ID tidak valid. Gunakan OF01–OF14 atau ME15–ME50.'); return }
    if (!loginGroupId) { setNotice('Pilih kegiatan/grup touring terlebih dahulu.'); return }
    if (!loginThemeId) { setNotice('Belum ada tema touring aktif. Hubungi Admin.'); return }
    try {
      const response = await fetch(`${API_BASE}/api/member/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ member_number: number, group_id: Number(loginGroupId), theme_id: Number(loginThemeId) }) })
      const data = await readJson<{ member: { name: string; member_number: string; group_id: number }; theme: TouringTheme; session_token: string }>(response)
      setSessionToken(data.session_token)
      setMemberName(data.member.name)
      setMemberNumber(data.member.member_number)
      setActiveTheme(data.theme)
      setScreen('app')
      setNotice(`Selamat datang, ${data.member.name} · ${data.member.member_number}. Tema aktif: ${data.theme.name}`)
      await loadMemberGroups(data.member.member_number, data.member.group_id, data.session_token)
    } catch (error) { setNotice(`Login gagal: ${(error as Error).message}`) }
  }


  async function refreshPrivateInvitations(groupId = selectedMemberGroupId, name = memberNumber, tokenOverride?: string) {
    if (!groupId || !name.trim()) {
      setPrivateInvitations([])
      return
    }
    setPrivateBusy(true)
    try {
      const response = await fetch(`${API_BASE}/api/groups/${groupId}/rooms/private/invitations`, { headers: tokenOverride ? { Authorization: `Bearer ${tokenOverride}` } : memberAuthHeaders() })
      const data = await readJson<{ invitations: PrivateInvitation[] }>(response)
      setPrivateInvitations(data.invitations || [])
    } catch (error) {
      setNotice(`Gagal memuat undangan Private Room: ${(error as Error).message}`)
    } finally {
      setPrivateBusy(false)
    }
  }

  async function sendPrivateInvitation() {
    const invitee = privateInviteeName.trim().toUpperCase()
    if (!selectedMemberGroupId) {
      setNotice('Pilih grup touring terlebih dahulu.')
      return
    }
    if (!/^((OF)(0[1-9]|1[0-4])|(ME)(1[5-9]|[2-4][0-9]|50))$/.test(invitee)) {
      setNotice('Masukkan ID tujuan yang valid, misalnya OF02 atau ME15.')
      return
    }
    if (invitee === memberNumber) {
      setNotice('Anda tidak dapat mengundang diri sendiri.')
      return
    }
    setPrivateBusy(true)
    try {
      const response = await fetch(`${API_BASE}/api/groups/${selectedMemberGroupId}/rooms/private/invite`, {
        method: 'POST',
        headers: memberAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ invitee_id: invitee }),
      })
      const data = await readJson<{ message?: string }>(response)
      setPrivateInviteeName('')
      setNotice(data.message || 'Undangan Private Room berhasil dikirim.')
    } catch (error) {
      setNotice(`Gagal mengirim undangan: ${(error as Error).message}`)
    } finally {
      setPrivateBusy(false)
    }
  }

  async function respondPrivateInvitation(invitation: PrivateInvitation, accepted: boolean) {
    if (!selectedMemberGroupId) return
    setPrivateBusy(true)
    try {
      const response = await fetch(`${API_BASE}/api/groups/${selectedMemberGroupId}/rooms/private/invitations/${invitation.id}/respond`, {
        method: 'POST',
        headers: memberAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ accepted }),
      })
      const data = await readJson<{ message?: string }>(response)
      setNotice(data.message || (accepted ? 'Undangan diterima.' : 'Undangan ditolak.'))
      await refreshPrivateInvitations()
    } catch (error) {
      setNotice(`Gagal memproses undangan: ${(error as Error).message}`)
    } finally {
      setPrivateBusy(false)
    }
  }

  async function chooseRoom(room: Room) {
    if (!selectedMemberGroupId) { setNotice('Anda belum terdaftar pada grup touring. Hubungi Admin.'); return }
    setRoomSwitching(true)
    try {
      if (voiceRoom) {
        await voiceRoom.disconnect()
        setVoiceRoom(null); setVoiceConnected(false); setVoiceSpeaking(false)
        remoteAudioElements.current.forEach((element) => element.remove())
        remoteAudioElements.current.clear()
      }
      const response = await fetch(`${API_BASE}/api/groups/${selectedMemberGroupId}/rooms/switch`, {
        method: 'POST',
        headers: memberAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ room_type: room.id }),
      })
      await readJson<{ message: string; active_room: RoomId }>(response)
      setActiveRoom(room.id)
      setNotice(`${room.title} dipilih sebagai ruang aktif. Audio belum diaktifkan.`)
    } catch (error) { setNotice(`Tidak dapat masuk ${room.title}: ${(error as Error).message}`) }
    finally { setRoomSwitching(false) }
  }


  async function connectVoice() {
    if (!selectedMemberGroupId) { setNotice('Pilih grup touring terlebih dahulu.'); return }
    if (voiceRoom && voiceConnected) { setNotice('Audio sudah terhubung.'); return }
    setVoiceBusy(true)
    try {
      const response = await fetch(`${API_BASE}/api/voice/token`, {
        method: 'POST',
        headers: memberAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ room_type: activeRoom }),
      })
      const data = await readJson<{ server_url: string; token: string; room_name: string }>(response)
      const room = new LiveKitRoom({ adaptiveStream: true, dynacast: true })
      room.on(RoomEvent.TrackSubscribed, (track, publication, participant) => {
        if (track.kind === Track.Kind.Audio) {
          const element = track.attach()
          element.autoplay = true
          element.setAttribute('playsinline', 'true')
          document.body.appendChild(element)
          remoteAudioElements.current.set(`${participant.identity}:${publication.trackSid}`, element)
        }
      })
      room.on(RoomEvent.TrackUnsubscribed, (track) => {
        track.detach().forEach((element) => element.remove())
      })
      room.on(RoomEvent.Disconnected, () => {
        setVoiceConnected(false)
        setVoiceSpeaking(false)
        setVoiceRoom(null)
      })
      await room.connect(data.server_url, data.token)
      setVoiceRoom(room)
      setVoiceConnected(true)
      setNotice(`Audio terhubung ke ${activeRoom.toUpperCase()}. Tekan dan tahan PTT untuk bicara.`)
    } catch (error) {
      setNotice(`Gagal menghubungkan audio: ${(error as Error).message}`)
    } finally {
      setVoiceBusy(false)
    }
  }

  async function disconnectVoice() {
    if (!voiceRoom) return
    setVoiceBusy(true)
    try {
      await voiceRoom.localParticipant.setMicrophoneEnabled(false)
      await voiceRoom.disconnect()
      remoteAudioElements.current.forEach((element) => element.remove())
      remoteAudioElements.current.clear()
      setVoiceRoom(null)
      setVoiceConnected(false)
      setVoiceSpeaking(false)
      setNotice('Koneksi audio diputus.')
    } catch (error) {
      setNotice(`Gagal memutus audio: ${(error as Error).message}`)
    } finally {
      setVoiceBusy(false)
    }
  }

  async function startPtt() {
    if (!voiceRoom || !voiceConnected || voiceBusy || voiceSpeaking) return
    try {
      await voiceRoom.localParticipant.setMicrophoneEnabled(true)
      setVoiceSpeaking(true)
    } catch (error) {
      setNotice(`Mikrofon tidak dapat diaktifkan: ${(error as Error).message}. Periksa izin mikrofon browser.`)
    }
  }

  async function stopPtt() {
    if (!voiceRoom || !voiceSpeaking) return
    try {
      await voiceRoom.localParticipant.setMicrophoneEnabled(false)
    } catch (error) {
      setNotice(`Gagal mematikan mikrofon: ${(error as Error).message}`)
    } finally {
      setVoiceSpeaking(false)
    }
  }

  useEffect(() => () => {
    if (voiceRoom) void voiceRoom.disconnect()
    remoteAudioElements.current.forEach((element) => element.remove())
  }, [voiceRoom])

  function openAdmin() { setShowSettings(true); setAdminThemes([]); setAdminLoaded(false); setAdminGroups([]); setAdminGroupsLoaded(false); setSelectedAdminGroupId(null); setAdminGroupMembers([]); setEditingThemeId(null); setThemeDraft(''); setLogoFile(null) }

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="#home" aria-label="RIDE LINK home" onClick={(e) => { e.preventDefault(); if (activeTheme) setScreen('app') }}>
          {club.logo_url ? <img src={logoSrc} alt={`Logo ${club.club_name}`} style={{ width: 43, height: 43, objectFit: 'contain', borderRadius: 10, background: '#142235', border: '1px solid #34445a' }} /> : <span className="brand-mark"><RadioTower size={25} strokeWidth={2.2} /></span>}
          <span><strong>{club.club_name || 'RIDE LINK CLUB'}</strong><small>POWERED BY RIDE LINK</small></span>
        </a>
        <div className="top-actions"><span className="connection-pill"><span className="status-dot"/> API CONNECTED</span>{screen === 'app' && <button className="icon-button desktop-settings" onClick={openAdmin} aria-label="Pengaturan Admin"><Settings size={19}/></button>}<button className="icon-button mobile-menu" onClick={() => setMenuOpen(!menuOpen)} aria-label="Menu">{menuOpen ? <X/> : <Menu/>}</button></div>
      </header>

      {menuOpen && <div className="mobile-menu-panel"><button onClick={() => { openAdmin(); setMenuOpen(false) }}><Settings size={17}/> Admin · Profil Klub & Tema</button><button onClick={() => { setSessionToken(''); setMemberName(''); setMemberNumber(''); setMemberGroups([]); setPrivateInvitations([]); setScreen('login'); setMenuOpen(false); void loadPublicThemes(); void loadPublicGroups() }}><LogIn size={17}/> Halaman Login</button></div>}

      {screen === 'login' ? (
        <section className="login-wrap">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20, padding: 12, background: '#142235', border: '1px solid #34445a', borderRadius: 14 }}>
            {club.logo_url ? <img src={logoSrc} alt="Logo klub" style={{ width: 58, height: 58, objectFit: 'contain', borderRadius: 10, background: '#0e1a2a' }} /> : <span className="brand-mark"><RadioTower size={25}/></span>}
            <div><strong style={{ display: 'block', fontSize: 14 }}>{club.club_name || 'RIDE LINK CLUB'}</strong><small style={{ color: '#91a1b5' }}>Touring community on RIDE LINK</small></div>
          </div>
          <div className="eyebrow"><span className="eyebrow-line"/> MEMBER ACCESS</div>
          <h1>Welcome to<br/><span>your ride.</span></h1>
          <p className="login-intro">Masuk ke ruang komunikasi komunitas touring Anda.</p>
          <div className="login-card">
            <div className="login-card-heading"><span className="login-icon"><LogIn size={20}/></span><div><strong>Member Login</strong><small>Masuk ke kegiatan touring</small></div></div>
            <label>Grup / Kegiatan Touring</label>
            <select value={loginGroupId} onChange={(e) => setLoginGroupId(e.target.value)}>
              {publicGroups.length === 0 && <option value="">Belum ada grup touring aktif</option>}
              {publicGroups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
            </select>
            <label>ID Anggota</label><input value={loginMemberNumber} onChange={(e) => setLoginMemberNumber(e.target.value.toUpperCase())} placeholder="Contoh: OF01 atau ME15" maxLength={4} autoCapitalize="characters" />
            <p className="field-help">Gunakan ID yang diberikan Admin. Nama anggota akan muncul otomatis setelah ID diverifikasi.</p>
            <label><CalendarDays size={14}/> Tema Touring</label>
            <select value={loginThemeId} onChange={(e) => setLoginThemeId(e.target.value)}>{themes.length === 0 && <option value="">Memuat tema dari server...</option>}{themes.filter((item) => item.is_active).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
            <p className="field-help">Tema aktif dikelola Admin dan diambil dari server.</p>
            <button className="login-submit" onClick={() => void login()}>MASUK KE RIDE LINK <ChevronRight size={17}/></button>
            <button className="admin-link" onClick={openAdmin}><Shield size={14}/> Admin: Kelola Klub & Tema Touring</button>
          </div>
        </section>
      ) : (
        <>
          <section className="event-banner"><div className="event-banner-label"><CalendarDays size={14}/> ACTIVE TOURING THEME</div><h2>{activeTheme?.name ?? 'Tema belum tersedia'}</h2><div className="event-banner-footer"><span>{club.club_name.toUpperCase()}</span><span>MEMBER: {memberNumber} · {memberName.toUpperCase()}</span></div></section>
          <section className="welcome" id="home"><div className="eyebrow"><span className="eyebrow-line"/> TOURING COMMUNICATION PLATFORM</div><h1>Ride together.<br/><span>Talk freely.</span></h1><p>Satu aplikasi untuk komunikasi pribadi, seluruh rombongan, dan petugas touring.</p>
            <div className="group-summary"><div className="group-icon">{club.logo_url ? <img src={logoSrc} alt="Logo klub" style={{ width: 39, height: 39, objectFit: 'contain', borderRadius: 8 }}/> : <Radio size={20}/>}</div><div className="group-copy"><strong>{club.club_name}</strong><span>Club identity · RIDE LINK</span></div><div className="rider-count"><strong>-- / 50</strong><span>riders</span></div></div>
          </section>

          <section className="active-panel" style={{ marginBottom: 18 }}>
            <div className="active-panel-heading">
              <div><span className="section-kicker">YOUR TOURING ACCESS</span><h2>Grup Saya</h2></div>
              <span className="switch-label">{memberGroupLoading ? 'MEMUAT...' : `${memberGroups.length} GRUP`}</span>
            </div>
            {memberGroups.length > 0 ? (
              <>
                <label style={{ display: 'block', color: '#cbd5e1', fontSize: 11, marginBottom: 8 }}>Pilih grup touring</label>
                <select className="theme-input" value={selectedMemberGroupId ?? ''} onChange={(e) => { const id = e.target.value ? Number(e.target.value) : null; setSelectedMemberGroupId(id); void refreshPrivateInvitations(id, memberNumber) }}>
                  {memberGroups.map((g) => <option key={g.id} value={g.id}>{g.name} · {g.role.replace('_', ' ').toUpperCase()}</option>)}
                </select>
                <p className="settings-note">Jabatan Anda: <strong>{memberGroups.find((g) => g.id === selectedMemberGroupId)?.role.replace('_', ' ').toUpperCase() ?? '-'}</strong>. Akses ruang ditentukan backend.</p>
              </>
            ) : <p className="settings-note">Belum ada grup yang ditautkan ke nama anggota ini. Minta Admin mendaftarkan nama Anda ke grup touring.</p>}
          </section>
          <section className="active-panel" style={{ marginBottom: 18 }}>
            <div className="active-panel-heading">
              <div><span className="section-kicker">PRIVATE COMMUNICATION</span><h2>Private Room · Undangan</h2></div>
              <button className="icon-button" type="button" onClick={() => void refreshPrivateInvitations()} disabled={privateBusy} aria-label="Refresh undangan"><RefreshCw size={17}/></button>
            </div>
            <p className="settings-note">Undang anggota dari grup yang sama. Persetujuan undangan diperlukan sebelum Private Room dapat digunakan.</p>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 12 }}>
              <input className="theme-input" style={{ flex: '1 1 220px', minWidth: 0 }} value={privateInviteeName} onChange={(e) => setPrivateInviteeName(e.target.value)} placeholder="ID tujuan, misalnya ME16 / OF02" maxLength={4}/>
              <button className="save-theme-button" style={{ flex: '0 0 auto' }} type="button" onClick={() => void sendPrivateInvitation()} disabled={privateBusy || !selectedMemberGroupId}><UserPlus size={16}/> KIRIM UNDANGAN</button>
            </div>
            <div style={{ marginTop: 16 }}>
              <strong style={{ display: 'block', color: '#dbeafe', fontSize: 12, marginBottom: 8 }}>Undangan masuk</strong>
              {privateBusy
                ? <p className="settings-note">Memproses undangan...</p>
                : privateInvitations.filter((item) => item.accepted === 0).length === 0
                  ? <p className="settings-note">Belum ada undangan masuk yang menunggu persetujuan. Tekan tombol refresh untuk memeriksa undangan baru.</p>
                  : privateInvitations.filter((item) => item.accepted === 0).map((item) => (
                    <div key={item.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', padding: 12, marginTop: 8, border: '1px solid #34445a', borderRadius: 10, background: '#142235' }}>
                      <div><strong style={{ color: '#fff' }}>{item.invited_by_id} · {item.invited_by || 'Anggota'}</strong><div style={{ color: '#91a1b5', fontSize: 11, marginTop: 3 }}>Mengundang Anda ke Private Room</div></div>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button className="save-theme-button" type="button" onClick={() => void respondPrivateInvitation(item, true)} disabled={privateBusy}><Check size={15}/> TERIMA</button>
                        <button className="icon-button" type="button" onClick={() => void respondPrivateInvitation(item, false)} disabled={privateBusy} aria-label="Tolak undangan"><X size={16}/></button>
                      </div>
                    </div>
                  ))}
            </div>
          </section>
          <section className="rooms-section" id="rooms"><div className="section-heading"><div><span className="section-kicker">CHOOSE YOUR CHANNEL</span><h2>Communication rooms</h2></div><span className="room-count">03 ROOMS</span></div>
            <div className="room-grid">{rooms.map((room) => { const Icon = room.icon; const active = activeRoom === room.id; return <button key={room.id} className={`room-card ${room.color} ${active ? 'selected' : ''}`} onClick={() => void chooseRoom(room)} disabled={roomSwitching || !selectedMemberGroupId}><div className="room-card-top"><span className="room-icon"><Icon size={22}/></span><span className="room-arrow"><ChevronRight size={19}/></span></div><span className="room-subtitle">{room.subtitle}</span><strong className="room-title">{room.title}</strong><span className="room-description">{room.description}</span><span className="room-access"><LockKeyhole size={13}/>{room.access}</span><span className="room-select">{active ? 'SELECTED' : roomSwitching ? 'SWITCHING...' : 'OPEN ROOM'} <ChevronRight size={14}/></span></button> })}</div>
          </section>
          <section className="active-panel"><div className="active-panel-heading"><div><span className="section-kicker">CURRENT SELECTION</span><h2>Active room</h2></div><span className="switch-label">ONE ROOM AT A TIME</span></div><div className="active-room-row"><span className={`active-room-icon ${selected.color}`}><selected.icon size={21}/></span><div className="active-room-copy"><strong>{selected.title}</strong><span>{selected.subtitle}</span></div><span className="active-badge">SELECTED</span></div><div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 16 }}>
             {!voiceConnected
               ? <button className="save-theme-button" type="button" onClick={() => void connectVoice()} disabled={voiceBusy || !selectedMemberGroupId}><Wifi size={16}/> {voiceBusy ? 'MENGHUBUNGKAN...' : 'HUBUNGKAN AUDIO'}</button>
               : <button className="icon-button" type="button" onClick={() => void disconnectVoice()} disabled={voiceBusy}>PUTUS AUDIO</button>}
           </div>
           <div className="ptt-area">
             <button className="ptt-button" disabled={!voiceConnected || voiceBusy}
               onPointerDown={(event) => { event.preventDefault(); void startPtt() }}
               onPointerUp={() => void stopPtt()}
               onPointerCancel={() => void stopPtt()}
               onPointerLeave={() => { if (voiceSpeaking) void stopPtt() }}
               onContextMenu={(event) => event.preventDefault()}>
               <Mic size={27}/><strong>{voiceSpeaking ? 'SEDANG TRANSMIT' : 'PUSH TO TALK'}</strong><span>TEKAN & TAHAN UNTUK BICARA</span>
             </button>
             <p>{voiceConnected ? (voiceSpeaking ? 'Mikrofon aktif · audio dikirim' : 'Audio terhubung · mikrofon standby') : 'Hubungkan audio terlebih dahulu'}</p>
           </div></section>
          <section className="quick-status"><div className="quick-status-item"><Bluetooth size={17}/><span>Audio device</span><strong>Not connected</strong></div><div className="quick-status-item"><Wifi size={17}/><span>Network</span><strong>{voiceConnected ? 'Connected' : 'Not connected'}</strong></div><div className="quick-status-item"><Signal size={17}/><span>Voice service</span><strong>{voiceConnected ? 'LiveKit Online' : 'Standby'}</strong></div></section>
          <div className="back-login-row"><button onClick={() => { setSessionToken(''); setMemberName(''); setMemberNumber(''); setMemberGroups([]); setPrivateInvitations([]); setScreen('login'); void loadPublicThemes(); void loadPublicGroups(); void loadClub() }}>← Kembali ke Login</button></div>
        </>
      )}

      {notice && <div className="notice" role="status"><CircleHelp size={17}/><span>{notice}</span><button onClick={() => setNotice('')} aria-label="Tutup pemberitahuan"><X size={16}/></button></div>}
      <footer className="footer"><span>RIDE LINK <b>·</b> MVP V1.0</span><span>BUILT FOR THE ROAD</span></footer>

      {showSettings && <div className="modal-backdrop" onClick={() => setShowSettings(false)}><section className="settings-modal" onClick={(event) => event.stopPropagation()}>
        <div className="modal-heading"><div><span className="section-kicker">ADMIN CONTROL</span><h2>Profil Klub & Tema Touring</h2></div><button className="icon-button" onClick={() => setShowSettings(false)} aria-label="Tutup"><X/></button></div>
        <div className="admin-theme-note"><Shield size={17}/> Pengaturan identitas klub dan tema hanya dapat dilakukan Admin.</div>
        <label>Admin Key</label><input className="theme-input" type="password" value={adminKey} onChange={(e) => setAdminKey(e.target.value)} placeholder="Masukkan Admin Key" autoComplete="off" />
        <button className="save-theme-button" onClick={() => void loadAdminThemes()} disabled={adminLoading}><RefreshCw size={16}/> {adminLoading ? 'MEMUAT...' : 'MASUK / MUAT DATA ADMIN'}</button>
        <div style={{ marginTop: 22, paddingTop: 17, borderTop: '1px solid #2c3c51' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12, color: '#e5aa58', fontSize: 11, fontWeight: 800, letterSpacing: 1 }}> <ImageIcon size={16}/> IDENTITAS KLUB</div>
          <label>Nama Klub</label><input className="theme-input" value={clubNameDraft} onChange={(e) => setClubNameDraft(e.target.value)} placeholder="Contoh: JATENG RIDERS" maxLength={80}/>
          <button className="save-theme-button" onClick={() => void saveClubName()} disabled={savingClub}><Save size={16}/> {savingClub ? 'MENYIMPAN...' : 'SIMPAN NAMA KLUB'}</button>
          <label style={{ marginTop: 16 }}>Logo Klub (PNG, JPG, WebP · Maks. 2 MB)</label>
          <input className="theme-input" type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setLogoFile(e.target.files?.[0] || null)} />
          {logoFile && <p className="settings-note">File dipilih: {logoFile.name} ({(logoFile.size / 1024).toFixed(0)} KB)</p>}
          {club.logo_url && <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 12, padding: 10, background: '#0e1a2a', borderRadius: 10 }}><img src={logoSrc} alt="Preview logo klub" style={{ width: 64, height: 64, objectFit: 'contain', borderRadius: 8, background: '#142235' }}/><span style={{ color: '#b8c6d6', fontSize: 11 }}>Logo klub tersimpan di server</span></div>}
          <button className="save-theme-button" onClick={() => void uploadClubLogo()} disabled={savingClub || !logoFile}><Upload size={16}/> {savingClub ? 'MENGUNGGAH...' : 'UPLOAD LOGO KLUB'}</button>
        </div>
        {adminLoaded && <div style={{ marginTop: 22, paddingTop: 17, borderTop: '1px solid #2c3c51' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12, color: '#e5aa58', fontSize: 11, fontWeight: 800, letterSpacing: 1 }}><CalendarDays size={16}/> PENGELOLAAN TEMA TOURING</div>
          <label>Daftar Tema Touring</label>
          {adminThemes.length > 0 ? <div className="admin-theme-list">{adminThemes.map((item) => <div key={item.id} className="admin-theme-item"><button className="admin-theme-select" onClick={() => { setEditingThemeId(item.id); setThemeDraft(item.name) }}><span>{item.name}</span>{item.is_active ? <b><Check size={13}/> AKTIF</b> : <small>PILIH</small>}</button>{!item.is_active && <button className="admin-theme-activate" onClick={() => void activateTheme(item.id)} disabled={savingTheme}>Aktifkan</button>}</div>)}</div> : <p className="settings-note">Belum ada tema yang tercatat pada daftar Admin. Bro tetap bisa membuat tema baru di bawah.</p>}
          <label style={{ marginTop: 18 }}>{editingThemeId !== null ? 'Edit Nama Tema' : 'Buat Tema Baru'}</label>
          <input className="theme-input" value={themeDraft} onChange={(e) => setThemeDraft(e.target.value)} placeholder="Contoh: TOURING WONOGIRI – BROMO 2026" maxLength={70}/>
          <p className="settings-note">Tema disimpan ke database backend. Pilih tema lalu aktifkan agar muncul pada login anggota.</p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="save-theme-button" onClick={() => void saveTheme()} disabled={savingTheme}><Save size={16}/> {savingTheme ? 'MENYIMPAN...' : editingThemeId !== null ? 'SIMPAN PERUBAHAN' : 'BUAT TEMA TOURING'}</button>
            <button className="admin-link" onClick={() => { setEditingThemeId(null); setThemeDraft('') }}><Plus size={15}/> Tema Baru</button>
          </div>
        </div>}

        <div style={{ marginTop: 22, paddingTop: 17, borderTop: '1px solid #2c3c51' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12, color: '#e5aa58', fontSize: 11, fontWeight: 800, letterSpacing: 1 }}>
            <UsersRound size={16}/> MANAJEMEN GRUP & ANGGOTA
          </div>
          <button className="save-theme-button" onClick={() => void loadAdminGroups()} disabled={!adminLoaded || savingGroup}>
            <RefreshCw size={16}/> {adminGroupsLoaded ? 'REFRESH DAFTAR GRUP' : 'MUAT DAFTAR GRUP'}
          </button>
          {!adminLoaded && <p className="settings-note">Masukkan Admin Key dan muat data Admin terlebih dahulu.</p>}
          {adminLoaded && <>
            <label style={{ marginTop: 16 }}>Buat Grup Touring</label>
            <input className="theme-input" value={groupDraft} onChange={(e) => setGroupDraft(e.target.value)} placeholder="Contoh: JATENG RIDERS - BROMO" maxLength={80}/>
            <label>Tautkan Tema Touring (opsional)</label>
            <select className="theme-input" value={groupThemeDraft} onChange={(e) => setGroupThemeDraft(e.target.value)}>
              <option value="">Tanpa tema khusus</option>
              {adminThemes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            <button className="save-theme-button" onClick={() => void createGroup()} disabled={savingGroup}><Plus size={16}/> {savingGroup ? 'MENYIMPAN...' : 'BUAT GRUP TOURING'}</button>
            {adminGroupsLoaded && <>
              <label style={{ marginTop: 18 }}>Daftar Grup</label>
              {adminGroups.length === 0 ? <p className="settings-note">Belum ada grup touring. Buat grup pertama di atas.</p> :
                <div className="admin-theme-list">
                  {adminGroups.map((g) => <div key={g.id} className="admin-theme-item">
                    <button className="admin-theme-select" onClick={() => void loadAdminGroupMembers(g.id)}>
                      <span>{g.name}</span>{g.is_active ? <b>AKTIF</b> : <small>NONAKTIF</small>}
                    </button>
                    {g.is_active && <button className="admin-theme-activate" onClick={() => void deactivateGroup(g.id)} disabled={savingGroup}><Trash2 size={13}/> Nonaktifkan</button>}
                  </div>)}
                </div>}
            </>}
            {selectedAdminGroupId !== null && <>
              <label style={{ marginTop: 18 }}>Tambah Anggota · {adminGroups.find((g) => g.id === selectedAdminGroupId)?.name}</label>
              <input className="theme-input" value={newMemberName} onChange={(e) => setNewMemberName(e.target.value)} placeholder="Nama anggota sesuai login" maxLength={60}/>
              <select className="theme-input" value={newMemberRole} onChange={(e) => setNewMemberRole(e.target.value)}>
                <option value="member">Member</option><option value="road_captain">Road Captain</option><option value="sweeper">Sweeper</option><option value="marshal">Marshal</option><option value="officer">Officer</option>
              </select>
              <button className="save-theme-button" onClick={() => void addGroupMember()} disabled={savingGroup}><UserPlus size={16}/> TAMBAHKAN ANGGOTA</button>
              <label style={{ marginTop: 18 }}>Daftar Anggota ({adminGroupMembers.length})</label>
              {adminGroupMembers.length === 0 ? <p className="settings-note">Belum ada anggota pada grup ini.</p> :
                <div className="admin-theme-list">
                  {adminGroupMembers.map((m) => <div key={m.id} style={{ padding: 11, border: '1px solid #34445a', borderRadius: 10, marginBottom: 8 }}>
                    <strong style={{ display: 'block', fontSize: 12 }}>{m.member_number || 'ID belum tersedia'} · {m.member_name}</strong>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 8 }}>
                      <select className="theme-input" value={m.role} disabled={savingGroup} onChange={(e) => void changeGroupMember(m, e.target.value, m.status)}>
                        <option value="member">Member</option><option value="road_captain">Road Captain</option><option value="sweeper">Sweeper</option><option value="marshal">Marshal</option><option value="officer">Officer</option>
                      </select>
                      <select className="theme-input" value={m.status} disabled={savingGroup} onChange={(e) => void changeGroupMember(m, m.role, e.target.value)}>
                        <option value="active">Aktif</option><option value="inactive">Nonaktif</option>
                      </select>
                    </div>
                  </div>)}
                </div>}
            </>}
          </>}
        </div>
      </section></div>}
    </main>
  )
}
