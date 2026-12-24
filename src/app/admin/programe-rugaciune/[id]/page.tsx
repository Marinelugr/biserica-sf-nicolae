import ProgramEditor from '@/components/admin/programe/ProgramEditor'

export const metadata = { title: 'Program de rugăciune — Admin' }

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <ProgramEditor id={(await params).id} />
}
