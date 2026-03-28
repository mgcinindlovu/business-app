import React, { useState, useEffect, useMemo } from 'react';
import { 
  collection, 
  query, 
  where, 
  onSnapshot, 
  addDoc, 
  updateDoc, 
  deleteDoc, 
  doc, 
  serverTimestamp, 
  getDocFromServer,
  Timestamp,
  orderBy,
  limit
} from 'firebase/firestore';
import { onAuthStateChanged, User } from 'firebase/auth';
import { db, auth, signIn, logOut } from './firebase';
import { 
  Plus, 
  Trash2, 
  Edit2, 
  TrendingUp, 
  Package, 
  ShoppingCart, 
  AlertTriangle, 
  LogOut, 
  LogIn,
  X,
  CheckCircle2,
  BarChart3
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

// --- Types ---

interface Product {
  id: string;
  name: string;
  stock: number;
  costPrice: number;
  sellingPrice: number;
  category?: string;
  authorId: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

interface Sale {
  id: string;
  productId: string;
  productName: string;
  quantity: number;
  totalAmount: number;
  profit: number;
  saleDate: Timestamp;
  authorId: string;
}

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: any;
}

// --- Error Handling ---

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
}

// --- Components ---

const ErrorBoundary = ({ children }: { children: React.ReactNode }) => {
  const [hasError, setHasError] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    const handleError = (event: ErrorEvent) => {
      setHasError(true);
      setErrorMessage(event.message);
    };
    window.addEventListener('error', handleError);
    return () => window.removeEventListener('error', handleError);
  }, []);

  if (hasError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-red-50 p-4">
        <div className="bg-white p-8 rounded-2xl shadow-xl max-w-md w-full border border-red-100">
          <AlertTriangle className="w-12 h-12 text-red-500 mb-4" />
          <h1 className="text-2xl font-bold text-gray-900 mb-2">Something went wrong</h1>
          <p className="text-gray-600 mb-6">{errorMessage || 'An unexpected error occurred.'}</p>
          <button 
            onClick={() => window.location.reload()}
            className="w-full py-3 bg-red-600 text-white rounded-xl font-semibold hover:bg-red-700 transition-colors"
          >
            Reload Application
          </button>
        </div>
      </div>
    );
  }

  return <>{children}</>;
};

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [products, setProducts] = useState<Product[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'dashboard' | 'inventory' | 'sales'>('dashboard');
  
  // Modal states
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [isSaleModalOpen, setIsSaleModalOpen] = useState(false);
  const [selectedProductForSale, setSelectedProductForSale] = useState<Product | null>(null);

  // Auth Listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setIsAuthReady(true);
    });
    return () => unsubscribe();
  }, []);

  // Connection Test
  useEffect(() => {
    async function testConnection() {
      try {
        await getDocFromServer(doc(db, 'test', 'connection'));
      } catch (error) {
        if (error instanceof Error && error.message.includes('the client is offline')) {
          console.error("Please check your Firebase configuration.");
        }
      }
    }
    testConnection();
  }, []);

  // Data Listeners
  useEffect(() => {
    if (!user || !isAuthReady) return;

    setLoading(true);

    const productsQuery = query(
      collection(db, 'products'),
      where('authorId', '==', user.uid),
      orderBy('createdAt', 'desc')
    );

    const salesQuery = query(
      collection(db, 'sales'),
      where('authorId', '==', user.uid),
      orderBy('saleDate', 'desc'),
      limit(50)
    );

    const unsubProducts = onSnapshot(productsQuery, (snapshot) => {
      const pData = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Product));
      setProducts(pData);
      setLoading(false);
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'products'));

    const unsubSales = onSnapshot(salesQuery, (snapshot) => {
      const sData = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Sale));
      setSales(sData);
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'sales'));

    return () => {
      unsubProducts();
      unsubSales();
    };
  }, [user, isAuthReady]);

  // --- Calculations ---

  const stats = useMemo(() => {
    const totalSales = sales.reduce((acc, s) => acc + s.totalAmount, 0);
    const totalProfit = sales.reduce((acc, s) => acc + s.profit, 0);
    const lowStockCount = products.filter(p => p.stock < 5).length;
    const inventoryValue = products.reduce((acc, p) => acc + (p.stock * p.costPrice), 0);

    return { totalSales, totalProfit, lowStockCount, inventoryValue };
  }, [sales, products]);

  // --- Actions ---

  const handleSaveProduct = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!user) return;

    const formData = new FormData(e.currentTarget);
    const productData = {
      name: formData.get('name') as string,
      stock: Number(formData.get('stock')),
      costPrice: Number(formData.get('costPrice')),
      sellingPrice: Number(formData.get('sellingPrice')),
      category: formData.get('category') as string,
      authorId: user.uid,
      updatedAt: serverTimestamp(),
    };

    try {
      if (editingProduct) {
        await updateDoc(doc(db, 'products', editingProduct.id), productData);
      } else {
        await addDoc(collection(db, 'products'), {
          ...productData,
          createdAt: serverTimestamp(),
        });
      }
      setIsProductModalOpen(false);
      setEditingProduct(null);
    } catch (error) {
      handleFirestoreError(error, editingProduct ? OperationType.UPDATE : OperationType.CREATE, 'products');
    }
  };

  const handleDeleteProduct = async (id: string) => {
    if (!window.confirm('Are you sure you want to delete this product?')) return;
    try {
      await deleteDoc(doc(db, 'products', id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, 'products');
    }
  };

  const handleRecordSale = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!user || !selectedProductForSale) return;

    const formData = new FormData(e.currentTarget);
    const quantity = Number(formData.get('quantity'));

    if (quantity > selectedProductForSale.stock) {
      alert('Not enough stock available!');
      return;
    }

    const totalAmount = quantity * selectedProductForSale.sellingPrice;
    const totalCost = quantity * selectedProductForSale.costPrice;
    const profit = totalAmount - totalCost;

    try {
      // 1. Create sale record
      await addDoc(collection(db, 'sales'), {
        productId: selectedProductForSale.id,
        productName: selectedProductForSale.name,
        quantity,
        totalAmount,
        profit,
        saleDate: serverTimestamp(),
        authorId: user.uid,
      });

      // 2. Update product stock
      await updateDoc(doc(db, 'products', selectedProductForSale.id), {
        stock: selectedProductForSale.stock - quantity,
        updatedAt: serverTimestamp(),
      });

      setIsSaleModalOpen(false);
      setSelectedProductForSale(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'sales/products');
    }
  };

  // --- Render Helpers ---

  if (!isAuthReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-indigo-600"></div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-white flex flex-col items-center justify-center p-6">
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-md w-full text-center"
        >
          <div className="bg-indigo-600 w-20 h-20 rounded-3xl flex items-center justify-center mx-auto mb-8 shadow-2xl shadow-indigo-200">
            <TrendingUp className="w-10 h-10 text-white" />
          </div>
          <h1 className="text-4xl font-bold text-gray-900 mb-4 tracking-tight">Business Tracker Pro</h1>
          <p className="text-gray-600 mb-10 text-lg">Manage your inventory, track sales, and monitor profits with ease.</p>
          <button 
            onClick={signIn}
            className="w-full flex items-center justify-center gap-3 py-4 bg-gray-900 text-white rounded-2xl font-semibold hover:bg-gray-800 transition-all shadow-lg hover:shadow-xl active:scale-95"
          >
            Sign in with Google
          </button>
        </motion.div>
      </div>
    );
  }

  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-gray-50 text-gray-900 font-sans">
        {/* Navigation */}
        <nav className="bg-white border-b border-gray-200 sticky top-0 z-30">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex justify-between h-16 items-center">
              <div className="flex items-center gap-2">
                <div className="bg-indigo-600 p-1.5 rounded-lg">
                  <TrendingUp className="w-5 h-5 text-white" />
                </div>
                <span className="font-bold text-xl tracking-tight hidden sm:block">Business Tracker</span>
              </div>
              
              <div className="flex items-center gap-4">
                <div className="hidden md:flex items-center gap-1 bg-gray-100 p-1 rounded-xl">
                  <TabButton active={activeTab === 'dashboard'} onClick={() => setActiveTab('dashboard')} icon={<BarChart3 className="w-4 h-4" />} label="Dashboard" />
                  <TabButton active={activeTab === 'inventory'} onClick={() => setActiveTab('inventory')} icon={<Package className="w-4 h-4" />} label="Inventory" />
                  <TabButton active={activeTab === 'sales'} onClick={() => setActiveTab('sales')} icon={<ShoppingCart className="w-4 h-4" />} label="Sales" />
                </div>
                
                <div className="flex items-center gap-3 pl-4 border-l border-gray-200">
                  <img src={user.photoURL || ''} alt="" className="w-8 h-8 rounded-full border border-gray-200" />
                  <button onClick={logOut} className="p-2 text-gray-500 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors">
                    <LogOut className="w-5 h-5" />
                  </button>
                </div>
              </div>
            </div>
          </div>
          
          {/* Mobile Tab Bar */}
          <div className="md:hidden flex items-center justify-around p-2 bg-white border-t border-gray-100">
            <TabButton active={activeTab === 'dashboard'} onClick={() => setActiveTab('dashboard')} icon={<BarChart3 className="w-5 h-5" />} label="Dashboard" vertical />
            <TabButton active={activeTab === 'inventory'} onClick={() => setActiveTab('inventory')} icon={<Package className="w-5 h-5" />} label="Inventory" vertical />
            <TabButton active={activeTab === 'sales'} onClick={() => setActiveTab('sales')} icon={<ShoppingCart className="w-5 h-5" />} label="Sales" vertical />
          </div>
        </nav>

        <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
          <AnimatePresence mode="wait">
            {activeTab === 'dashboard' && (
              <motion.div 
                key="dashboard"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                className="space-y-8"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <StatCard label="Total Sales" value={`$${stats.totalSales.toLocaleString()}`} icon={<ShoppingCart className="text-blue-600" />} color="bg-blue-50" />
                  <StatCard label="Total Profit" value={`$${stats.totalProfit.toLocaleString()}`} icon={<TrendingUp className="text-green-600" />} color="bg-green-50" />
                  <StatCard label="Inventory Value" value={`$${stats.inventoryValue.toLocaleString()}`} icon={<Package className="text-purple-600" />} color="bg-purple-50" />
                  <StatCard label="Low Stock Items" value={stats.lowStockCount.toString()} icon={<AlertTriangle className="text-amber-600" />} color="bg-amber-50" />
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                  <div className="lg:col-span-2 bg-white p-6 rounded-2xl shadow-sm border border-gray-100">
                    <div className="flex justify-between items-center mb-6">
                      <h2 className="text-lg font-bold">Recent Sales</h2>
                      <button onClick={() => setActiveTab('sales')} className="text-indigo-600 text-sm font-semibold hover:underline">View all</button>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full">
                        <thead>
                          <tr className="text-left text-xs font-bold text-gray-400 uppercase tracking-wider border-b border-gray-50">
                            <th className="pb-3">Product</th>
                            <th className="pb-3">Qty</th>
                            <th className="pb-3">Amount</th>
                            <th className="pb-3">Profit</th>
                            <th className="pb-3">Date</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-50">
                          {sales.slice(0, 5).map(sale => (
                            <tr key={sale.id} className="text-sm">
                              <td className="py-4 font-medium">{sale.productName}</td>
                              <td className="py-4 text-gray-600">{sale.quantity}</td>
                              <td className="py-4 font-semibold">${sale.totalAmount}</td>
                              <td className="py-4 text-green-600 font-semibold">+${sale.profit}</td>
                              <td className="py-4 text-gray-400">{sale.saleDate?.toDate().toLocaleDateString()}</td>
                            </tr>
                          ))}
                          {sales.length === 0 && (
                            <tr>
                              <td colSpan={5} className="py-8 text-center text-gray-400 italic">No sales recorded yet.</td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100">
                    <h2 className="text-lg font-bold mb-6">Low Stock Alerts</h2>
                    <div className="space-y-4">
                      {products.filter(p => p.stock < 5).slice(0, 6).map(product => (
                        <div key={product.id} className="flex items-center justify-between p-3 bg-amber-50 rounded-xl border border-amber-100">
                          <div className="flex items-center gap-3">
                            <div className="w-2 h-2 rounded-full bg-amber-500"></div>
                            <span className="font-medium text-sm">{product.name}</span>
                          </div>
                          <span className="text-xs font-bold text-amber-700">{product.stock} left</span>
                        </div>
                      ))}
                      {products.filter(p => p.stock < 5).length === 0 && (
                        <div className="py-8 text-center">
                          <CheckCircle2 className="w-10 h-10 text-green-500 mx-auto mb-2 opacity-20" />
                          <p className="text-gray-400 text-sm">All stock levels healthy!</p>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </motion.div>
            )}

            {activeTab === 'inventory' && (
              <motion.div 
                key="inventory"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                className="space-y-6"
              >
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                  <h1 className="text-2xl font-bold">Inventory Management</h1>
                  <button 
                    onClick={() => { setEditingProduct(null); setIsProductModalOpen(true); }}
                    className="flex items-center gap-2 px-5 py-2.5 bg-indigo-600 text-white rounded-xl font-semibold hover:bg-indigo-700 transition-all shadow-md hover:shadow-lg"
                  >
                    <Plus className="w-5 h-5" />
                    Add Product
                  </button>
                </div>

                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full">
                      <thead>
                        <tr className="bg-gray-50 text-left text-xs font-bold text-gray-500 uppercase tracking-wider">
                          <th className="px-6 py-4">Product Name</th>
                          <th className="px-6 py-4">Category</th>
                          <th className="px-6 py-4">Stock</th>
                          <th className="px-6 py-4">Cost</th>
                          <th className="px-6 py-4">Selling</th>
                          <th className="px-6 py-4">Margin</th>
                          <th className="px-6 py-4 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {products.map(product => (
                          <tr key={product.id} className="hover:bg-gray-50 transition-colors group">
                            <td className="px-6 py-4">
                              <div className="font-semibold text-gray-900">{product.name}</div>
                            </td>
                            <td className="px-6 py-4">
                              <span className="px-2.5 py-1 bg-gray-100 text-gray-600 rounded-lg text-xs font-medium">{product.category || 'General'}</span>
                            </td>
                            <td className="px-6 py-4">
                              <span className={`font-bold ${product.stock < 5 ? 'text-red-600' : 'text-gray-900'}`}>{product.stock}</span>
                            </td>
                            <td className="px-6 py-4 text-gray-500">${product.costPrice}</td>
                            <td className="px-6 py-4 font-semibold text-gray-900">${product.sellingPrice}</td>
                            <td className="px-6 py-4">
                              <span className="text-green-600 font-medium">${product.sellingPrice - product.costPrice}</span>
                            </td>
                            <td className="px-6 py-4 text-right space-x-2">
                              <button 
                                onClick={() => { setSelectedProductForSale(product); setIsSaleModalOpen(true); }}
                                className="p-2 text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors"
                                title="Record Sale"
                              >
                                <ShoppingCart className="w-4 h-4" />
                              </button>
                              <button 
                                onClick={() => { setEditingProduct(product); setIsProductModalOpen(true); }}
                                className="p-2 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                              >
                                <Edit2 className="w-4 h-4" />
                              </button>
                              <button 
                                onClick={() => handleDeleteProduct(product.id)}
                                className="p-2 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </td>
                          </tr>
                        ))}
                        {products.length === 0 && (
                          <tr>
                            <td colSpan={7} className="px-6 py-12 text-center text-gray-400 italic">No products in inventory. Start by adding one!</td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </motion.div>
            )}

            {activeTab === 'sales' && (
              <motion.div 
                key="sales"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                className="space-y-6"
              >
                <div className="flex justify-between items-center">
                  <h1 className="text-2xl font-bold">Sales History</h1>
                </div>

                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full">
                      <thead>
                        <tr className="bg-gray-50 text-left text-xs font-bold text-gray-500 uppercase tracking-wider">
                          <th className="px-6 py-4">Date</th>
                          <th className="px-6 py-4">Product</th>
                          <th className="px-6 py-4 text-center">Quantity</th>
                          <th className="px-6 py-4">Total Amount</th>
                          <th className="px-6 py-4">Profit</th>
                          <th className="px-6 py-4 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {sales.map(sale => (
                          <tr key={sale.id} className="hover:bg-gray-50 transition-colors">
                            <td className="px-6 py-4 text-sm text-gray-500">
                              {sale.saleDate?.toDate().toLocaleString()}
                            </td>
                            <td className="px-6 py-4 font-semibold text-gray-900">{sale.productName}</td>
                            <td className="px-6 py-4 text-center text-gray-600">{sale.quantity}</td>
                            <td className="px-6 py-4 font-bold text-gray-900">${sale.totalAmount}</td>
                            <td className="px-6 py-4">
                              <span className="px-2.5 py-1 bg-green-50 text-green-700 rounded-lg text-xs font-bold">+${sale.profit}</span>
                            </td>
                            <td className="px-6 py-4 text-right">
                              <button 
                                onClick={async () => {
                                  if (window.confirm('Delete this sale record? This will NOT restore stock.')) {
                                    await deleteDoc(doc(db, 'sales', sale.id));
                                  }
                                }}
                                className="p-2 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </td>
                          </tr>
                        ))}
                        {sales.length === 0 && (
                          <tr>
                            <td colSpan={6} className="px-6 py-12 text-center text-gray-400 italic">No sales recorded yet.</td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </main>

        {/* Product Modal */}
        <AnimatePresence>
          {isProductModalOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
              <motion.div 
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden"
              >
                <div className="px-6 py-4 border-b border-gray-100 flex justify-between items-center bg-gray-50">
                  <h3 className="font-bold text-lg">{editingProduct ? 'Edit Product' : 'Add New Product'}</h3>
                  <button onClick={() => setIsProductModalOpen(false)} className="p-1 hover:bg-gray-200 rounded-full transition-colors">
                    <X className="w-5 h-5" />
                  </button>
                </div>
                <form onSubmit={handleSaveProduct} className="p-6 space-y-4">
                  <div>
                    <label className="block text-sm font-bold text-gray-700 mb-1">Product Name</label>
                    <input name="name" defaultValue={editingProduct?.name} required className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none transition-all" placeholder="e.g. Wireless Mouse" />
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-bold text-gray-700 mb-1">Stock Qty</label>
                      <input name="stock" type="number" defaultValue={editingProduct?.stock} required className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none transition-all" />
                    </div>
                    <div>
                      <label className="block text-sm font-bold text-gray-700 mb-1">Category</label>
                      <input name="category" defaultValue={editingProduct?.category} className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none transition-all" placeholder="Electronics" />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-bold text-gray-700 mb-1">Cost Price ($)</label>
                      <input name="costPrice" type="number" step="0.01" defaultValue={editingProduct?.costPrice} required className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none transition-all" />
                    </div>
                    <div>
                      <label className="block text-sm font-bold text-gray-700 mb-1">Selling Price ($)</label>
                      <input name="sellingPrice" type="number" step="0.01" defaultValue={editingProduct?.sellingPrice} required className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none transition-all" />
                    </div>
                  </div>
                  <div className="pt-4">
                    <button type="submit" className="w-full py-3 bg-indigo-600 text-white rounded-xl font-bold hover:bg-indigo-700 transition-all shadow-lg shadow-indigo-100">
                      {editingProduct ? 'Update Product' : 'Add to Inventory'}
                    </button>
                  </div>
                </form>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Sale Modal */}
        <AnimatePresence>
          {isSaleModalOpen && selectedProductForSale && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
              <motion.div 
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden"
              >
                <div className="px-6 py-4 border-b border-gray-100 flex justify-between items-center bg-indigo-600 text-white">
                  <h3 className="font-bold text-lg">Record Sale</h3>
                  <button onClick={() => setIsSaleModalOpen(false)} className="p-1 hover:bg-white/20 rounded-full transition-colors">
                    <X className="w-5 h-5" />
                  </button>
                </div>
                <div className="p-6 bg-indigo-50 border-b border-indigo-100">
                  <div className="text-sm text-indigo-600 font-bold uppercase tracking-wider mb-1">Product</div>
                  <div className="text-xl font-bold text-gray-900">{selectedProductForSale.name}</div>
                  <div className="flex justify-between mt-4">
                    <div>
                      <div className="text-xs text-gray-500 uppercase font-bold">Price</div>
                      <div className="font-bold text-lg">${selectedProductForSale.sellingPrice}</div>
                    </div>
                    <div className="text-right">
                      <div className="text-xs text-gray-500 uppercase font-bold">Available Stock</div>
                      <div className="font-bold text-lg">{selectedProductForSale.stock}</div>
                    </div>
                  </div>
                </div>
                <form onSubmit={handleRecordSale} className="p-6 space-y-6">
                  <div>
                    <label className="block text-sm font-bold text-gray-700 mb-2">Quantity to Sell</label>
                    <input 
                      name="quantity" 
                      type="number" 
                      min="1" 
                      max={selectedProductForSale.stock} 
                      defaultValue="1" 
                      required 
                      className="w-full px-4 py-4 text-2xl font-bold text-center rounded-2xl border-2 border-indigo-100 focus:border-indigo-600 outline-none transition-all" 
                    />
                  </div>
                  <button type="submit" className="w-full py-4 bg-indigo-600 text-white rounded-2xl font-bold text-lg hover:bg-indigo-700 transition-all shadow-xl shadow-indigo-200 flex items-center justify-center gap-2">
                    <ShoppingCart className="w-6 h-6" />
                    Complete Sale
                  </button>
                </form>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </div>
    </ErrorBoundary>
  );
}

// --- Subcomponents ---

function TabButton({ active, onClick, icon, label, vertical = false }: { active: boolean, onClick: () => void, icon: React.ReactNode, label: string, vertical?: boolean }) {
  return (
    <button 
      onClick={onClick}
      className={`
        flex items-center gap-2 px-4 py-2 rounded-lg font-semibold transition-all
        ${vertical ? 'flex-col gap-1 py-3 px-2 text-[10px]' : 'text-sm'}
        ${active ? 'bg-white text-indigo-600 shadow-sm' : 'text-gray-500 hover:text-gray-900 hover:bg-gray-50'}
      `}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

function StatCard({ label, value, icon, color }: { label: string, value: string, icon: React.ReactNode, color: string }) {
  return (
    <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 flex items-center gap-4">
      <div className={`w-12 h-12 rounded-xl flex items-center justify-center ${color}`}>
        {icon}
      </div>
      <div>
        <div className="text-xs font-bold text-gray-400 uppercase tracking-wider">{label}</div>
        <div className="text-2xl font-bold text-gray-900">{value}</div>
      </div>
    </div>
  );
}
