import { useEffect } from 'react'
import { useRouter } from 'expo-router'
import { useAuth } from '../src/context/AuthContext'
import { LoadingScreen } from '../src/components/ui/LoadingScreen'

export default function Index() {
  const { isAuthenticated, user, isLoading } = useAuth()
  const router = useRouter()

  useEffect(() => {
    if (isLoading) return
    if (!isAuthenticated) {
      router.replace('/(auth)/login')
    } else {
      const role = user?.role
      if (role === 'FARM_OWNER') router.replace('/(owner)/dashboard')
      else if (role === 'TECHNICIAN') router.replace('/(technician)/dashboard')
      else if (role === 'ADMIN') router.replace('/(admin)/dashboard')
      else router.replace('/(auth)/login')
    }
  }, [isAuthenticated, isLoading, user])

  return <LoadingScreen message="SwiftletCare đang khởi động..." />
}
